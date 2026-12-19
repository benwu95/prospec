import * as path from 'node:path';
import { forbiddenArtifacts, isStatusBefore, type ChangeStatus } from '../types/change.js';
import { ConfigNotFound, PrerequisiteError } from '../types/errors.js';
import { checkAcceptanceReadiness } from '../lib/acceptance-baseline.js';
import type { captureChangeMetadata } from '../lib/change-metadata.js';
import { resolveConfigPath, resolveMaxStationRetries, resolveMaxVerifierConfirmations, validateConfig } from '../lib/config.js';
import { reduceEscalationHistory } from '../lib/escalation.js';
import { captureFileInputs } from '../lib/fs-utils.js';
import type { requirePremise } from '../lib/premise.js';
import { requireTransition } from '../lib/workflow-admission.js';
import { capturePlanDirection, resolveDirectionPause } from './plan-direction.js';

export function captureWorkflowConfig(cwd: string) {
  const configPath = resolveConfigPath(cwd);
  const { values, recheck } = captureFileInputs({ config: configPath });
  if (values.config == null) throw new ConfigNotFound(configPath);
  return { config: validateConfig(values.config, configPath), recheck };
}

export function prepareTransition(
  changeDir: string,
  target: ChangeStatus,
  meta: ReturnType<typeof captureChangeMetadata>,
  premise: ReturnType<typeof requirePremise>,
  settings: ReturnType<typeof captureWorkflowConfig>,
) {
  const { metadata } = meta;
  const advancing = isStatusBefore(metadata.status, target);
  const fromPlan = target === 'tasks' && !forbiddenArtifacts(metadata.scale).includes('plan.md');
  const source = fromPlan ? 'plan.md' : 'proposal.md';
  const input = target === 'implemented' ? null : captureFileInputs({ source: path.join(changeDir, source) });
  if (input && input.values.source == null) {
    throw new PrerequisiteError(
      `${source} does not exist in .prospec/changes/${path.basename(changeDir)}/`,
      source === 'proposal.md'
        ? 'Run `prospec change story` first to create a change request'
        : 'Run `prospec change plan` first to generate an implementation plan',
    );
  }
  const readiness = checkAcceptanceReadiness(metadata);
  if (input && source === 'proposal.md' && !readiness.ready) {
    throw new PrerequisiteError(
      readiness.reason ?? 'acceptance scenarios have not been frozen',
      readiness.suggestion,
    );
  }
  let direction: ReturnType<typeof capturePlanDirection> | undefined;
  if (advancing) {
    const history = reduceEscalationHistory(metadata.quality_log, resolveMaxStationRetries(settings.config));
    if (fromPlan && metadata.status === 'plan') {
      const paused = resolveDirectionPause(settings.config, premise.assessment);
      direction = capturePlanDirection(changeDir, metadata, paused, history);
    }
    requireTransition(metadata, target, history, direction?.assessment, resolveMaxVerifierConfirmations(settings.config).limit);
  }

  function recheck(): void {
    premise.recheck();
    direction?.recheck();
    if (!meta.recheck() || !settings.recheck() || input?.recheck() === false) {
      throw new PrerequisiteError(
        'Workflow inputs changed before writing',
        'Re-run the command against the current configuration, metadata and artifacts',
      );
    }
  }
  return { advancing, legacyBaseline: readiness.legacy, recheck };
}
