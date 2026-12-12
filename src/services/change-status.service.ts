import { nextWorkflowTarget } from '../lib/workflow-admission.js';
import { requirePremise } from '../lib/premise.js';
import * as path from 'node:path';
import {
  forbiddenArtifacts,
  GATE_OWNED_STATUSES,
  isStatusBefore,
  type ChangeStatus,
} from '../types/change.js';
import { InvalidTransitionError, PrerequisiteError, TestGateError } from '../types/errors.js';
import type { TestGateOutcome } from '../types/station.js';
import {
  appendTestGateWarning,
  captureChangeMetadata,
  writeChangeMetadataDoc,
} from '../lib/change-metadata.js';
import { assessCurrentTestEvidence } from '../lib/drift-assessment.js';
import { captureFileInputs } from '../lib/fs-utils.js';
import { captureWorkflowConfig, prepareTransition } from './workflow-transition.js';
import { resolveChange } from './change-resolver.js';
import { execute as reportChangeProgress } from './change-progress.service.js';

// Re-exported from their canonical home in `types/change` so a command's
// registration can import the accepted `<to>` values without loading this
// service (and its transitive deps); consumers/tests keep their import path.
export { GATE_OWNED_STATUSES, STATION_SETTABLE_STATUSES } from '../types/change.js';

export interface ChangeStatusOptions {
  /** Explicit change name; resolved interactively when omitted. */
  change?: string;
  cwd?: string;
  quiet?: boolean;
  /** The target lifecycle status. */
  to: ChangeStatus;
}

export type { TestGateOutcome } from '../types/station.js';

export interface ChangeStatusResult {
  changeName: string;
  from: ChangeStatus;
  to: ChangeStatus;
  /** false when the change was already at the target (idempotent no-op). */
  changed: boolean;
  /** Present only on a real transition into `implemented`. */
  testGate?: TestGateOutcome;
  premise?: import('../types/premise.js').PremiseAssessment;
}

/**
 * `prospec change status <to>` — forward-only lifecycle transition.
 *
 * Re-running is idempotent (already at target → no-op); a backward or invalid
 * jump throws `InvalidTransitionError` listing the legal forward targets, and
 * the file is left untouched. The lifecycle order is the executable copy in
 * `types/change.ts` (`CHANGE_STATUSES` + `isStatusBefore`).
 */
export async function execute(options: ChangeStatusOptions): Promise<ChangeStatusResult> {
  const cwd = options.cwd ?? process.cwd();
  const changeName = await resolveChange(
    cwd,
    options.change,
    options.quiet,
    'Which change should transition status?',
  );

  if (GATE_OWNED_STATUSES.includes(options.to)) {
    throw new PrerequisiteError(
      `'${options.to}' is gate-owned and cannot be set via \`change status\``,
      options.to === 'verified'
        ? '`status: verified` is minted only by `prospec verify record` at grade S/A'
        : options.to === 'abandoned'
          ? '`status: abandoned` is minted only by `prospec change abandon`'
          : '`status: archived` is minted only by `prospec archive`',
    );
  }

  const metadataPath = path.join(cwd, '.prospec', 'changes', changeName, 'metadata.yaml');
  const meta = captureChangeMetadata(metadataPath, changeName);
  const { doc, metadata } = meta;
  const from = metadata.status;

  if (from === options.to) {
    return { changeName, from, to: options.to, changed: false };
  }
  if (!isStatusBefore(from, options.to)) {
    const next = nextWorkflowTarget(metadata);
    throw new InvalidTransitionError(changeName, from, options.to, next ? [next] : []);
  }

  const changeDir = path.dirname(metadataPath);
  const premise = requirePremise(changeDir, cwd);
  const settings = captureWorkflowConfig(cwd);
  const transition = prepareTransition(changeDir, options.to, meta, premise, settings);
  let recheckTests: (() => boolean) | undefined;
  let recheckImplementation: (() => boolean) | undefined;

  // Test gate (REQ-LIB-080 / REQ-SERVICES-103) — independent of tasks.md: a
  // checkbox-only completion never certifies tests. Judged against the TARGET's
  // live facts through the shared policy; an exemption lands its WARN in the
  // same metadata write as the status, and the observed facts are rechecked
  // right before that write so a verdict never lands on inputs that moved.
  let testGate: TestGateOutcome | undefined;
  if (options.to === 'implemented') {
    const assessment = await assessCurrentTestEvidence(cwd, changeName);
    const { decision } = assessment;
    if (decision.verdict === 'refuse') {
      throw new TestGateError({ changeName, entrance: 'implemented', reason: decision.reason });
    }
    if (decision.verdict === 'exempt') {
      const warningRecorded = appendTestGateWarning(doc, metadata, 'implemented', decision.reason);
      testGate = { verdict: 'exempt', exemption: decision.exemption, reason: decision.reason, warningRecorded };
    } else {
      testGate = { verdict: 'pass', warningRecorded: false, ...(decision.reuse ? { reuse: decision.reuse } : {}) };
    }
    recheckTests = assessment.recheck;
  }

  if (options.to === 'implemented' && forbiddenArtifacts(metadata.scale).includes('tasks.md')) {
    const { capturePromoteScaffold } = await import('./validate.service.js');
    const promotion = await capturePromoteScaffold(cwd, changeDir, { ...metadata, status: 'implemented' }, settings.config);
    if (!promotion.verdict.ok || !promotion.probed) {
      throw new PrerequisiteError(
        promotion.verdict.findings.map(f => f.message).join('; '),
        'Complete the reviewed backfill scaffold with prospec-promote-backfill',
      );
    }
    recheckImplementation = promotion.recheck;
  } else if (options.to === 'implemented') {
    recheckImplementation = captureFileInputs({ tasks: path.join(changeDir, 'tasks.md') }).recheck;
    const progress = await reportChangeProgress({ change: changeName, cwd, quiet: true });
    // Refuse only when there ARE code tasks left unchecked. A tasks.md with zero
    // code tasks (only [M]/[V]) is vacuously complete — `allCodeDone` is false in
    // that case (it requires codeTasks.length > 0), so gate on the count directly.
    if (progress.progress.total > 0 && progress.progress.checked < progress.progress.total) {
      throw new PrerequisiteError(
        `implementation is not complete — ${progress.progress.checked}/${progress.progress.total} code tasks checked`,
        progress.nextTask
          ? `Finish the code tasks (next: ${progress.nextTask}), marking each with \`prospec change progress --complete\`, before setting status: implemented`
          : 'Complete the code tasks before setting status: implemented',
      );
    }
  }

  function beforeCommit(): void {
    if (recheckTests && !recheckTests()) {
      throw new TestGateError({
        changeName,
        entrance: 'implemented',
        reason: 'test evidence, configuration or metadata changed before the write — nothing was written',
      });
    }
    if (recheckImplementation && !recheckImplementation()) {
      throw new PrerequisiteError('Implementation inputs changed before writing', 'Retry after the tasks or promotion scaffold and trust zone are stable');
    }
    transition.recheck();
  }
  beforeCommit();
  doc.set('status', options.to);
  await writeChangeMetadataDoc(metadataPath, doc, changeName, { beforeCommit });
  return { changeName, from, to: options.to, changed: true, premise: premise.assessment, ...(testGate ? { testGate } : {}) };
}
