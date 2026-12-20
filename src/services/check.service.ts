import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { mergeProof } from '../lib/merged-evidence.js';
import { captureChangeMetadata, readChangeMetadata, writeChangeMetadataDoc } from '../lib/change-metadata.js';
import { FINGERPRINT_VERSION, EVIDENCE_SCOPE, TestPolicySchema, type TestAttempt, type TestTier, type DimensionGradedBy } from '../types/change.js';
import { randomUUID } from 'node:crypto';
import {
  readConfig,
  resolveMaxStationRetries,
  resolveScopedTestCommand,
  resolveTestCommand,
  resolveTestQueueLeaseMs,
  resolveTestQueueWaitMs,
  resolveTestTimeoutMs,
} from '../lib/config.js';
import { atomicWrite, captureFileInputs } from '../lib/fs-utils.js';
import { reduceEscalationHistory } from '../lib/escalation.js';
import { matchesAcceptedReview, reviewInputDigest } from '../lib/review-merge.js';
import { pendingEscalation, requireReviewableStatus } from '../lib/workflow-admission.js';
import { renderTemplate } from '../lib/template.js';
import { computeChangeDigest, computeEvidenceStates, computeTestState, computeDeltaSpecDigest, isGitWorkTree } from '../lib/drift-sources.js';
import { assessCurrentDrift } from '../lib/drift-assessment.js';
import { indexInputsHint } from '../lib/drift-checker.js';
import { withTestQueue, type TestQueueWaitInfo } from '../lib/test-queue.js';
import { runTestCommand, type TestRunResult } from '../lib/test-runner.js';
import { resolveChange } from './change-resolver.js';
import { captureWorkflowConfig } from './workflow-transition.js';
import { DRIFT_REPORT_FILENAME, type DriftReport, type TestInputState } from '../types/drift-report.js';
import { MetadataWriteError, PrerequisiteError, TestTimeoutInvalid } from '../types/errors.js';
import type { AutoDraftResult } from '../types/auto-draft.js';
import type { TestQueueBusy } from '../types/test-queue.js';
import { execute as autoDraftExecute } from './auto-draft.service.js';

export interface CheckOptions {
  cwd?: string;
  /** Write the machine-readable report to prospec-report.json. */
  json?: boolean;
  /** Scaffold the Prospec Check workflows instead of running checks. */
  initCi?: boolean;
  /** Record the active change's review baseline (digest) instead of running checks. */
  recordReview?: boolean;
  /** Run the project's test command and record its outcome instead of running checks. */
  recordTests?: boolean;
  /** With `--record-tests`: run `test_evidence.scoped_command` and record a
   *  `tier: scoped` result, which only review merge accepts (REQ-SERVICES-133). */
  scoped?: boolean;
  /** Disambiguate which change `--record-review`/`--record-tests` targets when several are in flight. */
  change?: string;
  /** With `--record-review`: the reviewer's self-declared grading context,
   *  recorded into `review_provenance.graded_by`. Absent leaves the field unwritten. */
  gradedBy?: DimensionGradedBy;
  /** Auto-draft fix proposals for detected drift findings. */
  autoDraft?: boolean;
  /** Preview the drafting only. Named for its scope: `check`'s other writes
   *  (`--json`, the record modes) are unaffected, so a bare `dryRun` here would
   *  read as a whole-command promise this flag does not keep. */
  autoDraftDryRun?: boolean;
  /** With `--record-tests`: called once when the run has to wait for the test queue. */
  onQueueWait?: (info: TestQueueWaitInfo) => void;
}

export interface CheckResult {
  kind: 'report';
  report: DriftReport;
  /** True when any check failed — the CLI maps strict ∧ hasFail to exit 1. */
  hasFail: boolean;
  /** Absolute report path when --json was requested. */
  reportPath?: string;
  /** Result of auto-drafting fix changes if --auto-draft was requested. */
  autoDraftResult?: AutoDraftResult;
  /** Why drafting produced nothing, when it was requested and failed. The check
   *  verdicts and the report are unaffected — this is reported, never thrown. */
  autoDraftError?: string;
}

/** `skipped`: the comment workflow is not added beside an existing check workflow. */
export type InitCiFileStatus = 'created' | 'exists' | 'skipped';

export interface InitCiResult {
  kind: 'init-ci';
  files: Array<{ path: string; status: InitCiFileStatus }>;
}

export interface RecordReviewResult {
  kind: 'record-review';
  /** The change whose review baseline was recorded. */
  change: string;
  /** False when skipped honestly (e.g. not a git repo) — no fake digest written. */
  recorded: boolean;
  reason?: string;
  /** True when the review baseline was recorded but the change carries no
   *  delta-spec, so no delta-spec baseline could be. Disclosed rather than silent:
   *  the reader must be able to tell "recorded both" from "recorded one". */
  deltaSpecSkipped?: boolean;
}

export interface RecordTestsResult {
  kind: 'record-tests';
  /** The change whose test baseline was recorded. */
  change: string;
  /** False when skipped honestly (no test command, not a git repo, timeout). */
  recorded: boolean;
  reason?: string;
  /** The command that ran, when one did. */
  command?: string;
  /** Its exit code — recorded even when non-zero; a failing suite IS the fact. */
  exitCode?: number | null;
  /** True when the digest changed across the run — an artifact the suite wrote, or
   *  a real edit landing mid-run. Surfaced so the latter is never silently absorbed. */
  treeChangedDuringRun?: boolean;
  /** Set when the repository test queue did not grant the turn within the wait cap:
   *  nothing ran and metadata.yaml was not written. */
  busy?: TestQueueBusy;
  /** The signal that interrupted the run; the CLI exits with 128 plus its number. */
  interruptedBy?: string;
  /** A non-fatal note beside the outcome, e.g. a queue turn that could not be released. */
  warning?: string;
  /** Set for a scoped run (`--scoped`); absent for a full run. */
  tier?: 'scoped';
}

export const CI_WORKFLOW_PATH = '.github/workflows/prospec-check.yml';
export const CI_COMMENT_WORKFLOW_PATH = '.github/workflows/prospec-check-comment.yml';

/**
 * Execute the drift check — thin orchestration only (REQ-SERVICES-027):
 * collectors gather repo facts, the pure evaluators in lib/drift-checker
 * produce the report, and this service handles config resolution and the
 * optional report/workflow writes.
 */
export async function execute(
  options: CheckOptions,
): Promise<CheckResult | InitCiResult | RecordReviewResult | RecordTestsResult> {
  const cwd = options.cwd ?? process.cwd();
  const config = await readConfig(cwd);

  // Named modes return before the drift run, so drafting could never happen in
  // them. Refusing beats silently ignoring the flag the caller typed.
  if (options.autoDraft || options.autoDraftDryRun) {
    const conflicting = (
      [
        ['--init-ci', options.initCi],
        ['--record-review', options.recordReview],
        ['--record-tests', options.recordTests],
      ] as const
    ).find(([, on]) => on);
    if (conflicting) {
      throw new PrerequisiteError(
        `--auto-draft cannot be combined with ${conflicting[0]} — that mode returns before any drift check runs`,
      );
    }
  }
  if (options.scoped && !options.recordTests) {
    throw new PrerequisiteError('--scoped has no effect without --record-tests', 'Run `prospec check --record-tests --scoped --change <name>`');
  }
  if (options.autoDraftDryRun && !options.autoDraft) {
    throw new PrerequisiteError('--auto-draft-dry-run has no effect without --auto-draft');
  }

  if (options.initCi) {
    return initCiWorkflow(cwd, config.tech_stack?.package_manager);
  }

  if (options.recordReview) {
    return recordReviewProvenance(cwd, options.change, options.gradedBy);
  }

  if (options.recordTests) {
    const tier: TestTier = options.scoped ? 'scoped' : 'full';
    return recordTestProvenance(cwd, options.change, tier, resolveScopedTestCommand(config) !== null, {
      waitMs: resolveTestQueueWaitMs(config),
      leaseMs: resolveTestQueueLeaseMs(config),
      ...(options.onQueueWait === undefined ? {} : { onWait: options.onQueueWait }),
    });
  }

  const { report } = await assessCurrentDrift(cwd);

  const result: CheckResult = {
    kind: 'report',
    report,
    hasFail: report.summary.fail_count > 0,
  };

  if (options.json) {
    const reportPath = path.resolve(cwd, DRIFT_REPORT_FILENAME);
    await atomicWrite(reportPath, `${JSON.stringify(report, null, 2)}\n`);
    result.reportPath = reportPath;
  }

  // Drafting runs LAST and cannot fail the check. It is a convenience built on
  // top of the verdicts, so a change directory that could not be written must
  // not discard the report or flip `--strict`'s exit code — the failure is
  // reported instead of thrown.
  if (options.autoDraft && report.structural.findings.length > 0) {
    try {
      result.autoDraftResult = await autoDraftExecute({
        cwd,
        findings: report.structural.findings,
        dryRun: options.autoDraftDryRun,
      });
    } catch (err) {
      result.autoDraftError = err instanceof Error ? err.message : String(err);
    }
  }

  return result;
}

/**
 * Render the hardened check and comment workflow templates — rerun-safe, never
 * overwrites. The check workflow is written last: it decides whether the pair is
 * scaffolded, so a failed comment write leaves nothing that stops a rerun.
 */
async function initCiWorkflow(cwd: string, packageManager?: string): Promise<InitCiResult> {
  const workflowPath = path.resolve(cwd, CI_WORKFLOW_PATH);
  const commentPath = path.resolve(cwd, CI_COMMENT_WORKFLOW_PATH);
  const commentExists = existsSync(commentPath);
  if (existsSync(workflowPath)) {
    return {
      kind: 'init-ci',
      files: [
        { path: workflowPath, status: 'exists' },
        { path: commentPath, status: commentExists ? 'exists' : 'skipped' },
      ],
    };
  }
  if (!commentExists) {
    await atomicWrite(commentPath, renderTemplate('init/prospec-check-comment.yml.hbs', {}));
  }
  const usePnpm = packageManager === 'pnpm';
  const content = renderTemplate('init/prospec-check.yml.hbs', {
    use_pnpm: usePnpm,
    install_cmd: usePnpm ? 'pnpm install --frozen-lockfile' : 'npm ci',
    check_cmd: usePnpm
      ? 'pnpm exec prospec check --strict --json'
      : 'npx prospec check --strict --json',
  });
  await atomicWrite(workflowPath, content);
  return {
    kind: 'init-ci',
    files: [
      { path: workflowPath, status: 'created' },
      { path: commentPath, status: commentExists ? 'exists' : 'created' },
    ],
  };
}

function captureDetail(before: string | null, current: { digest: string | null; reason?: string }): string {
  if (current.digest === null) return current.reason ? ` (${current.reason})` : '';
  return indexInputsHint(before !== null && current.digest !== before);
}

/**
 * Record the active change's review baseline (REQ-SERVICES-062). Run by
 * `prospec-review` at loop convergence so the digest is code-computed, not
 * hand-derived. Writes `review_provenance` into metadata.yaml with the
 * comment-preserving Document round-trip; a non-git repo yields no digest, so
 * it honestly skips rather than writing a fake baseline.
 */
async function recordReviewProvenance(
  cwd: string,
  explicitChange?: string,
  gradedBy?: DimensionGradedBy,
): Promise<RecordReviewResult> {
  // quiet=true keeps `check` non-interactive; with several in-flight changes it
  // errors with "use --change <name>", so --change is the disambiguation path.
  const change = await resolveChange(cwd, explicitChange, true, 'Which change to record the review for?');
  const metadataPath = path.join(cwd, '.prospec', 'changes', change, 'metadata.yaml');
  if (!existsSync(metadataPath)) {
    // resolveChange only guarantees the dir exists — honest skip, no fake baseline.
    return { kind: 'record-review', change, recorded: false, reason: 'metadata.yaml not found' };
  }
  const { doc, metadata, recheck } = captureChangeMetadata(metadataPath, change);
  const changeDir = path.dirname(metadataPath);
  const settings = captureWorkflowConfig(cwd);
  const { config } = settings;
  const observe = () => {
    if (config.test_evidence?.scope !== 'change') return { digest: computeChangeDigest(cwd) };
    const states = computeEvidenceStates(cwd, {
      config, configBytes: readFileSync(path.join(cwd, '.prospec.yaml')), command: resolveTestCommand(config, cwd),
    });
    const { review } = states.forChange!(change, metadata.related_modules);
    return { basis: states.mergeBasis, digest: review.digest, scoped: review.identity, reason: review.reason, full: states.repository.digest };
  };
  const { digest, scoped, reason, full, basis } = observe();
  if (digest === null) {
    return { kind: 'record-review', change, recorded: false, reason: reason ?? digestFailureReason(cwd) };
  }
  requireReviewableStatus(metadata.status);
  const files = captureFileInputs({
    review: path.join(changeDir, 'review.md'), delta: path.join(changeDir, 'delta-spec.md'),
  });
  const retries = resolveMaxStationRetries(settings.config);
  const log = metadata.quality_log ?? [];
  if (pendingEscalation(reduceEscalationHistory(log, retries))) {
    throw new PrerequisiteError('Pending escalation blocks review certification', 'Run `prospec status` and resolve the pending event');
  }
  const date = new Date().toISOString().slice(0, 10);
  const attempt_id = log.findLast(entry => entry.skill === 'prospec-review' && entry.accepted)?.attempt_id;
  const replay = mergeProof(change, 'review', basis, { attempt_id, digest, scope_digest: scoped?.scopeDigest });
  doc.set(
    'review_provenance',
    doc.createNode({
      attempt_id, ...replay,
      digest, date, fingerprint_version: scoped?.fingerprintVersion ?? FINGERPRINT_VERSION,
      scope: scoped?.scope ?? EVIDENCE_SCOPE, ...(scoped && { scope_digest: scoped.scopeDigest }),
      ...(gradedBy !== undefined ? { graded_by: gradedBy } : {}),
    }),
  );
  // The delta-spec baseline is stamped in the SAME write (REQ-SERVICES-082). Two
  // separate writes could record two different moments, and the whole point of
  // this fingerprint is to prove the landing blocks are the ones review saw.
  // A change with no delta-spec gets no field rather than a placeholder — the
  // evaluator skips it, and a fabricated value would make that skip impossible.
  const deltaSpecDigest = computeDeltaSpecDigest(changeDir);
  if (deltaSpecDigest !== null) {
    doc.set('delta_spec_provenance', doc.createNode({ digest: deltaSpecDigest, date }));
  }
  const inputDigest = reviewInputDigest(digest, deltaSpecDigest, files.values.delta != null, scoped);
  const current = observe();
  const stable = (now: ReturnType<typeof observe>) => now.digest === digest && now.full === full &&
    (!replay.merge_proof || JSON.stringify(now.basis) === JSON.stringify(basis)) &&
    computeDeltaSpecDigest(changeDir) === deltaSpecDigest && files.recheck() && settings.recheck() && recheck();
  if (inputDigest === undefined || !stable(current)) {
    const hint = captureDetail(digest, current);
    return { kind: 'record-review', change, recorded: false, reason: `review inputs changed or are unprovable${hint} — complete a valid review before recording` };
  }
  if (!matchesAcceptedReview(log, files.values.review ?? '', inputDigest)) {
    throw new PrerequisiteError(
      'A matching PASS from the latest review merge is required to record review evidence',
      'Complete a fresh `prospec review merge` for the current inputs and review.md before recording',
    );
  }
  await writeChangeMetadataDoc(metadataPath, doc, change, {
    beforeCommit: () => {
      const latest = observe();
      if (!stable(latest)) throw new PrerequisiteError(
        `Review inputs changed before recording${scoped ? captureDetail(digest, latest) : ''}`, 'Repeat the review on stable inputs',
      );
    },
  });
  return {
    kind: 'record-review',
    change,
    recorded: true,
    ...(deltaSpecDigest === null ? { deltaSpecSkipped: true } : {}),
  };
}

/** A null digest has two very different causes — misreporting a capture failure
 *  as "not a git repository" sends the developer to the wrong fix (issue #103). */
function digestFailureReason(cwd: string): string {
  return isGitWorkTree(cwd)
    ? 'could not compute the change digest (a git capture failed)'
    : 'not a git repository';
}

/**
 * Run the project's test command and record the outcome (REQ-SERVICES-068). The
 * ONE place `check` executes a project command, and it is flag-gated — the pure
 * check path stays read-only and deterministic, so the report a CI run produces is
 * still reproducible without ever spawning a suite.
 *
 * A non-zero exit code IS recorded: the fact verify must see is "the suite ran and
 * failed", and `evaluateTestProvenance` turns that into the FAIL. Only cases where
 * uncertified outcomes retain the latest attempt without creating passing provenance.
 */
interface QueueSettings {
  waitMs: number;
  leaseMs: number;
  onWait?: (info: TestQueueWaitInfo) => void;
}

/** Runs the suite for one attempt; the queued path routes it through the turn's session. */
type SuiteRunner = (command: string, timeoutMs: number) => Promise<TestRunResult>;

const QUEUE_ABORT_REASON = {
  'not-started': 'the test queue turn was lost before the suite started — re-run',
  lost: 'the test queue turn was lost while the suite ran; the suite was killed — re-run',
} as const;

async function recordTestProvenance(
  cwd: string,
  explicitChange: string | undefined,
  tier: TestTier,
  scopedConfigured: boolean,
  queue: QueueSettings,
): Promise<RecordTestsResult> {
  const change = await resolveChange(cwd, explicitChange, true, 'Which change to record the test run for?');
  const metadataPath = path.join(cwd, '.prospec', 'changes', change, 'metadata.yaml');
  const tierField = tier === 'scoped' ? { tier } : {};
  if (!existsSync(metadataPath)) {
    return { kind: 'record-tests', change, recorded: false, reason: 'metadata.yaml not found', ...tierField };
  }
  // Refused before a queue turn is taken: nothing runs and metadata is untouched.
  if (tier === 'scoped' && !scopedConfigured) {
    return { kind: 'record-tests', change, recorded: false, ...tierField,
      reason: 'no scoped test command — set test_evidence.scoped_command in .prospec.yaml, or record a full run without --scoped' };
  }
  // Outside a git work tree there is no repository to share a queue with, and the capture
  // below refuses before any suite is spawned.
  if (!isGitWorkTree(cwd)) {
    return recordUnderTurn(cwd, change, metadataPath, tier, (command, timeoutMs) => runTestCommand(cwd, command, timeoutMs));
  }
  const projectRoot = realpathSync(cwd);
  const outcome = await withTestQueue(
    {
      cwd,
      key: `${projectRoot}\u0000record-tests\u0000${change}`,
      label: `record-tests ${change}`,
      worktree: projectRoot,
      waitMs: queue.waitMs,
      leaseMs: queue.leaseMs,
      ...(queue.onWait === undefined ? {} : { onWait: queue.onWait }),
    },
    (session) => recordUnderTurn(cwd, change, metadataPath, tier, (command, timeoutMs) => (
      session.run(timeoutMs, (hooks) => runTestCommand(cwd, command, timeoutMs, undefined, hooks))
    )),
  );
  if (outcome.kind === 'busy') {
    return { kind: 'record-tests', change, recorded: false, reason: 'the repository test queue is busy — nothing was run', busy: outcome.busy, ...tierField };
  }
  return outcome.warning === undefined ? outcome.value : { ...outcome.value, warning: outcome.warning };
}

/** The record path proper: it runs only while the turn is held (or, outside git, unqueued). */
async function recordUnderTurn(
  cwd: string,
  change: string,
  metadataPath: string,
  tier: TestTier,
  runSuite: SuiteRunner,
): Promise<RecordTestsResult> {
  const id = randomUUID();
  const date = new Date().toISOString().slice(0, 10);
  // Only a scoped run writes `tier` (REQ-TYPES-120): a full run's nodes carry
  // exactly the fields they always did.
  const tierField = tier === 'scoped' ? { tier } as const : {};
  const { doc: initial } = readChangeMetadata(metadataPath, change);
  initial.set('test_attempt', initial.createNode({ id, date, outcome: 'running', ...tierField } satisfies TestAttempt));
  await writeChangeMetadataDoc(metadataPath, initial, change);
  // Command resolution reads repository inputs too; include it inside the fence.
  const capture = async () => {
    const configPath = path.join(cwd, '.prospec.yaml');
    const configBytes = readFileSync(configPath);
    const config = await readConfig(cwd);
    // A scoped record runs only the scoped command — never the full fallback the
    // assessment uses, or a key removed while queued would record a full run as scoped.
    const resolveCommand = () => tier === 'scoped' ? resolveScopedTestCommand(config) : resolveTestCommand(config, cwd);
    const command = resolveCommand();
    const timeoutMs = command === null ? null : resolveTestTimeoutMs(config);
    if (!configBytes.equals(readFileSync(configPath))) throw new Error('Configuration changed during command resolution');
    const context = { config, configBytes, command };
    if (config.test_evidence?.scope !== 'change') {
      return { command, timeoutMs, configBytes, state: computeTestState(cwd, context) };
    }
    const { metadata, recheck } = captureChangeMetadata(metadataPath, change);
    const observe = () => {
      const states = computeEvidenceStates(cwd, context);
      const { test } = states.forChange!(change, metadata.related_modules);
      return { test, full: states.repository.digest, basis: states.mergeBasis };
    };
    const { test, full, basis } = observe();
    const beforeCommit = (withProof: boolean) => {
      const now = observe();
      const sameCommand = resolveCommand() === command;
      if (full !== null && now.full === full && test.digest !== null && now.test.digest === test.digest
          && (!withProof || JSON.stringify(now.basis) === JSON.stringify(basis)) && sameCommand && recheck()) return;
      const detail = captureDetail(sameCommand ? test.digest : null, now.test);
      throw new PrerequisiteError(`Inputs changed before recording test success${detail}`, 'Run the full suite again on stable inputs');
    };
    return { command, timeoutMs, configBytes, state: test, full, basis, recheck, beforeCommit };
  };
  let observation: Awaited<ReturnType<typeof capture>>;
  let before: TestInputState = { digest: null, clean: null, identity: { fingerprintVersion: FINGERPRINT_VERSION, scope: EVIDENCE_SCOPE } };

  const finish = async (attempt: TestAttempt, result: RecordTestsResult, provenance?: Record<string, unknown>): Promise<RecordTestsResult> => {
    try {
      const { doc, metadata } = readChangeMetadata(metadataPath, change);
      if (metadata.test_attempt?.id !== id) return { ...result, recorded: false, reason: 'test attempt superseded — completion cannot overwrite a newer attempt' };
      doc.set('test_attempt', doc.createNode(attempt));
      if (provenance) doc.set('test_provenance', doc.createNode(provenance));
      const beforeCommit = attempt.outcome === 'passed' && observation.beforeCommit
        ? () => observation.beforeCommit!(!!provenance?.merge_proof) : undefined;
      await writeChangeMetadataDoc(metadataPath, doc, change, { beforeCommit });
      return result;
    } catch (error) {
      if (error instanceof MetadataWriteError) throw error;
      return { ...result, recorded: false, reason: `metadata.yaml changed during the run and no longer validates or cannot be written — re-run (${error instanceof Error ? error.message : String(error)})` };
    }
  };
  const trace = () => {
    const policy = TestPolicySchema.safeParse(before.identity.testPolicy);
    return {
      fingerprint_version: before.identity.fingerprintVersion, scope: before.identity.scope,
      ...(before.identity.scopeDigest && { scope_digest: before.identity.scopeDigest }),
      ...(policy.success ? { test_policy: policy.data } : {}),
    };
  };
  const skipped = async (outcome: TestAttempt['outcome'], reason: string, command?: string) =>
    finish({
      id, date, outcome, reason, ...tierField, ...(command && { command }),
      ...(before.digest !== null && { before_digest: before.digest, ...(before.identity.scopeDigest && trace()) }),
    }, { kind: 'record-tests', change, recorded: false, reason, ...tierField, ...(command && { command }) });
  let command: string | null;
  let timeoutMs: number | null;
  try {
    observation = await capture();
    ({ command, timeoutMs, state: before } = observation);
  } catch (error) {
    return skipped('unprovable', error instanceof TestTimeoutInvalid
      ? `${error.message} — ${error.suggestion}`
      : `test configuration is unreadable: ${String(error)}`);
  }
  if (command === null || timeoutMs === null) return skipped('unavailable', tier === 'scoped'
    ? 'no scoped test command — set test_evidence.scoped_command in .prospec.yaml'
    : 'no test command — set tech_stack.test_command in .prospec.yaml');
  if (before.digest === null) return skipped('unprovable', before.reason ?? digestFailureReason(cwd), command);
  const run = await runSuite(command, timeoutMs);
  let after: TestInputState;
  let commandStable = false;
  let inputsStable = false;
  let sameBasis = false;
  try {
    const observed = await capture();
    after = observed.state;
    sameBasis = JSON.stringify(observation.basis) === JSON.stringify(observed.basis);
    commandStable = observed.command === command && observed.configBytes.equals(observation.configBytes);
    inputsStable = observed.full === observation.full && (observation.recheck?.() ?? true);
  } catch (error) {
    after = { ...before, digest: null, reason: `test configuration is unreadable: ${String(error)}` };
  }
  const stable = commandStable && inputsStable && after.digest !== null && before.digest === after.digest
    && JSON.stringify(before.identity) === JSON.stringify(after.identity);
  const outcome: TestAttempt['outcome'] = run.timed_out ? 'timeout' : run.exit_code === null
    ? (run.error ? 'unavailable' : 'unprovable') : run.exit_code !== 0 ? 'failed' : stable ? 'passed' : 'unprovable';
  const detail = before.identity.scopeDigest
    ? captureDetail(commandStable ? before.digest : null, after)
    : indexInputsHint(commandStable && after.digest !== null && after.digest !== before.digest);
  const reason = run.timed_out ? `test run timed out after ${run.timeout_ms} ms (tech_stack.test_timeout_ms sets the cap)`
    : run.interrupted_by ? `test run interrupted by ${run.interrupted_by}`
    : run.queue_abort ? QUEUE_ABORT_REASON[run.queue_abort]
    : run.signal ? `test run killed by ${run.signal}` : run.error ?? (stable ? undefined
      : `inputs changed during test run or capture is unprovable${detail} — re-run against stable inputs`);
  // An aborted run carries no command of its own: the one that was resolved is the record.
  const ran = run.command === '' ? command : run.command;
  const proof = trace();
  const attempt: TestAttempt = { id, date, outcome, ...proof, ...tierField, command: ran, before_digest: before.digest,
    ...(after.digest !== null ? { after_digest: after.digest } : {}),
    ...(run.exit_code !== null ? { exit_code: run.exit_code } : {}),
    ...(run.signal ? { signal: run.signal } : {}), ...(reason ? { reason } : {}),
  };
  // Nonzero is durable even when after-capture fails; only certified success clears it.
  const recorded = outcome === 'passed' || outcome === 'failed';
  const provenance = recorded ? { command: ran, exit_code: run.exit_code, digest: before.digest, date,
    ...proof, ...tierField, attempt_id: id,
    ...(outcome === 'passed' && tier !== 'scoped' && sameBasis &&
      mergeProof(change, 'test', observation.basis, { ...proof, digest: before.digest, attempt_id: id })),
  } : undefined;
  return finish(attempt, { kind: 'record-tests', change, recorded, command: ran, ...tierField,
    exitCode: run.exit_code, treeChangedDuringRun: !stable, ...(reason ? { reason } : {}),
    ...(run.interrupted_by ? { interruptedBy: run.interrupted_by } : {}) }, provenance);

}
