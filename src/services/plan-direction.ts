import type { ArchiveInputs } from '../lib/archive-inputs.js';
import type { ChangeMetadata, EscalationHistory } from '../types/change.js';
import { PAUSE_AT_ENV_VAR } from '../types/config.js';
import { PrerequisiteError } from '../types/errors.js';
import type { PremiseAssessment } from '../types/premise.js';
import { capturePlanVersion } from '../lib/change-metadata.js';
import { resolvePauseAt } from '../lib/config.js';
import { canonicalDigest } from '../lib/escalation.js';
import { readCandidateFiles } from '../lib/plan-candidates.js';
import { assessPlanDirection, compareDirections, latestDirection } from '../lib/plan-direction.js';
import { isAiProposedPremise } from '../lib/premise.js';

export function resolveDirectionPause(config: Parameters<typeof resolvePauseAt>[0], premise: PremiseAssessment) {
  return resolvePauseAt(config, process.env, { aiProposedPremise: isAiProposedPremise(premise) }).includes('plan');
}

export function capturePlanDirection(
  changeDir: string, metadata: ChangeMetadata, paused: boolean, history: EscalationHistory,
  signPlan = false,
  archive?: ArchiveInputs,
) {
  const pauseOverride = process.env[PAUSE_AT_ENV_VAR];
  const version = capturePlanVersion(changeDir, archive);
  const single = signPlan || (metadata.status !== 'plan' && latestDirection(metadata).selection === 'plan');
  const files = single ? { candidates: [], decision: null } : readCandidateFiles(changeDir);
  const comparison = compareDirections(metadata, files);
  const assessment = assessPlanDirection(metadata, paused, history, version.digest, comparison);
  function recheck() {
    if (pauseOverride !== process.env[PAUSE_AT_ENV_VAR] || !version.recheck() ||
        (!single && canonicalDigest(files) !== canonicalDigest(readCandidateFiles(changeDir)))) {
      throw new PrerequisiteError('Plan inputs changed before writing', 'Check the current direction with `prospec status`');
    }
  }
  return { assessment, comparison, files, digest: version.digest, recheck };
}
