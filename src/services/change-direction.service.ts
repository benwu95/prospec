import * as path from 'node:path';
import { forbiddenArtifacts, type PlanDirection } from '../types/change.js';
import { PrerequisiteError } from '../types/errors.js';
import { captureChangeMetadata, writeChangeMetadataDoc } from '../lib/change-metadata.js';
import { resolveConfigPath, resolveMaxStationRetries, validateConfig } from '../lib/config.js';
import { reduceEscalationHistory } from '../lib/escalation.js';
import { captureFileInputs } from '../lib/fs-utils.js';
import { directionRequest, latestDirection } from '../lib/plan-direction.js';
import { requirePremise } from '../lib/premise.js';
import { resolveChange } from './change-resolver.js';
import { capturePlanDirection, resolveDirectionPause } from './plan-direction.js';

export interface ChangeDirectionOptions {
  cwd?: string;
  change?: string;
  quiet?: boolean;
  request?: string;
  newDecision?: boolean;
  select?: string;
  requestId?: string;
  note?: string;
}

export async function execute(options: ChangeDirectionOptions): Promise<{ requestId: string }> {
  const { request, select, requestId, note, newDecision = false } = options;
  if (request !== undefined
    ? !request.trim() || /[\r\n]/.test(request) || [select, requestId, note].some(value => value !== undefined)
    : !select || !requestId || !note?.trim() || newDecision) {
    throw new PrerequisiteError('Expected one direction request or answer',
      'Use --request <scope> [--new-decision] or --select <option> --request-id <id> --note <reply>');
  }
  const cwd = options.cwd ?? process.cwd();
  const name = await resolveChange(cwd, options.change, options.quiet, 'Which change is this direction for?');
  const dir = path.join(cwd, '.prospec', 'changes', name);
  const target = path.join(dir, 'metadata.yaml');
  const { doc, metadata, recheck } = captureChangeMetadata(target, name);
  if (metadata.status !== 'plan' || forbiddenArtifacts(metadata.scale).includes('plan.md')) {
    throw new PrerequisiteError('Direction requires an active plan', 'Run `prospec status` to find the current station');
  }
  const premise = requirePremise(dir, cwd);
  const configPath = resolveConfigPath(cwd);
  const settings = captureFileInputs({ config: configPath });
  const config = settings.values.config == null ? null : validateConfig(settings.values.config, configPath);
  const paused = resolveDirectionPause(config, premise.assessment);
  const history = reduceEscalationHistory(metadata.quality_log, resolveMaxStationRetries(config));
  const capture = capturePlanDirection(dir, metadata, paused, history);
  const { comparison, assessment } = capture;
  if (!comparison) {
    throw new PrerequisiteError('Missing or invalid candidate comparison', 'Repair the comparison with `prospec validate candidates`');
  }

  let entry: PlanDirection;
  if (request !== undefined) {
    const previous = latestDirection(metadata);
    if (!newDecision && (!paused || previous.selection || previous.request?.new_decision || assessment.state === 'complete')) {
      throw new PrerequisiteError('No routine choice is due', 'Use --new-decision for a new material decision');
    }
    entry = directionRequest(metadata, comparison, request, newDecision);
  } else {
    const choice = comparison.options.find(option => option === select);
    if (!choice || !requestId || !note || assessment.state !== 'choice' || assessment.stale ||
        assessment.request?.request_id !== requestId) {
      throw new PrerequisiteError('Invalid selection or stale direction request', 'Run `prospec status` and answer the current request');
    }
    entry = { kind: 'answer', request_id: requestId, selected_option: choice, note };
  }
  if (doc.has('plan_directions')) doc.addIn(['plan_directions'], doc.createNode(entry));
  else doc.set('plan_directions', doc.createNode([entry]));

  function beforeCommit() {
    if (!recheck() || !settings.recheck()) {
      throw new PrerequisiteError('Direction inputs changed before writing', 'Recheck the current request with `prospec status`');
    }
    premise.recheck();
    capture.recheck();
  }
  beforeCommit();
  await writeChangeMetadataDoc(target, doc, name, { beforeCommit });
  return { requestId: entry.request_id };
}
