import * as fs from 'node:fs';
import * as path from 'node:path';
import { PLAN_SIGNOFF_OPTIONS, forbiddenArtifacts, type VerifierConfirmation, type EscalationHistory, type NewQualityLogEntry, type GateResult, type PlanSignoffOption } from '../types/change.js';
import { EscalationError, MetadataWriteError, PrerequisiteError, SignoffWriteError } from '../types/errors.js';
import {
  VERIFIER_REPORT_SCHEMAS,
  isVerifierReportSkill,
  planningVerdictToGateResult,
  type DecisionPayload,
  type PlanConfirmation,
  type TasksConfirmation,
  type PlanVerifierReport,
  type TasksVerifierReport,
} from '../types/station.js';
import { PLAN_SIGNOFF_REMEDIES, PLAN_VERSION_SIGNOFF_REMEDIES } from '../types/status.js';
import {
  captureChangeMetadata,
  writeChangeMetadataDoc,
  appendQualityLogEntry,
  isReviewRoundCountsEntry,
  capturePlanVersion,
  latestStampedVerifierEntry,
  latestVerifierEntry,
  planVersionInputs,
  verifierGateResultOf,
} from '../lib/change-metadata.js';
import { sha256 } from '../lib/source-digest.js';
import { atomicWrite, captureFileInputs } from '../lib/fs-utils.js';
import { resolveConfigPath, resolveMaxStationRetries, resolveMaxVerifierConfirmations, validateConfig } from '../lib/config.js';
import {
  admitEscalation, canonicalAttemptId, canonicalDigest, escalationTransitions, escalationFailureDetails, escalationDecision,
  hasVerificationGrade, legacyEscalationRecords, manualOverrideReason, planningFlawsStreak, verifierConfirmation, planVersionDigest, reduceEscalationHistory,
} from '../lib/escalation.js';
import { ESCALATION_STATIONS, type PlanningAttemptInputs } from '../types/change.js';
import { BREAK_GLASS_PREFIX } from '../types/status.js';
import type { EscalationDecision } from '../types/cascade.js';
import { checkCandidateSet, parseDecision } from '../lib/artifact-validators.js';
import { CANDIDATES_DIR, DECISION_FILE, readCandidateFiles } from '../lib/plan-candidates.js';
import { todayIso } from '../lib/date-utils.js';
import { resolveChange } from './change-resolver.js';

export interface ChangeLogOptions {
  /** Explicit change name; resolved interactively when omitted. */
  change?: string;
  cwd?: string;
  quiet?: boolean;
  /** The entry to append; `date` defaults to today (bare ISO 8601 date).
   *  One of `entry` / `verifierReport` — never both. */
  entry?: Omit<NewQualityLogEntry, 'date'> & { date?: string };
  /**
   * The planning verifier's report file (plan / tasks station): validated
   * against the skill's schema in `VERIFIER_REPORT_SCHEMAS`, then turned into the
   * entry (`FLAWS` → `FAIL`; warnings = the payload's plus one line per non-PASS
   * dimension). The formal sink for a verdict the rubric used to ask the agent to
   * relay by hand.
   */
  verifierReport?: { skill: string; path: string; date?: string; resolveAttempt?: string; resolution?: string };
  /**
   * A human's plan sign-off (`--signoff <option>`): a candidate option at full scale,
   * `plan` at other scales; `recordSignoff` owns the acceptance rules. `notes` are the
   * human's `--warning`s.
   */
  signoff?: { skill: string; option: string; notes?: string[]; date?: string };
}

export interface ChangeLogResult {
  changeName: string;
  metadataPath: string;
  entry: NewQualityLogEntry;
  replay?: boolean;
  confirmation?: VerifierConfirmation;
  diagnostic?: string;
  escalation?: EscalationDecision;
  escalationHistory?: EscalationHistory;
}

async function captureLogDirection(
  changeDir: string, cwd: string, config: ReturnType<typeof validateConfig> | null,
  metadata: ReturnType<typeof captureChangeMetadata>['metadata'], history: EscalationHistory,
  signPlan = false,
) {
  if (metadata.status === 'story') {
    throw new PrerequisiteError('Enter plan before recording a plan audit or signature', 'Run prospec change plan first');
  }
  // Ordinary log entries do not need the Premise history or direction readers.
  const { readPremiseAssessment } = await import('../lib/premise.js');
  const { capturePlanDirection, resolveDirectionPause } = await import('./plan-direction.js');
  const premise = metadata.status === 'plan' ? readPremiseAssessment(changeDir, cwd) : undefined;
  const paused = !!premise && resolveDirectionPause(config, premise.assessment);
  const direction = paused || metadata.plan_directions?.length
    ? capturePlanDirection(changeDir, metadata, paused, history, signPlan) : undefined;
  function recheck() {
    premise?.recheck();
    if (premise && resolveDirectionPause(config, premise.assessment) !== paused) {
      throw new PrerequisiteError('Plan direction pause changed before writing', 'Check the current direction with prospec status');
    }
  }
  return { direction, recheck };
}

/**
 * `prospec change log` — append one structured quality_log entry.
 *
 * The judgment (result, warnings text, counts) is the caller's; this
 * service owns the serialization: canonical key order, YAML escaping as data,
 * comment-preserving write-back. Skills stop hand-writing quality_log YAML.
 */
export async function execute(options: ChangeLogOptions): Promise<ChangeLogResult> {
  const cwd = options.cwd ?? process.cwd();
  const sources = [options.entry, options.verifierReport, options.signoff].filter((s) => s !== undefined);
  if (sources.length > 1) {
    throw new PrerequisiteError(
      'More than one verdict source was supplied (composed entry, verifier report, sign-off)',
      'Record the verdict one way — one `change log` run has one verdict source',
    );
  }
  if (sources.length === 0) {
    throw new PrerequisiteError(
      'Nothing to record: none of --result, --verifier-report or --signoff was given',
      'Pass `--result <PASS|WARN|FAIL>` (with `--warning`s), `--verifier-report <file>` for a plan/tasks verifier payload, or `--signoff <option>` for a human plan sign-off',
    );
  }
  if (options.signoff !== undefined) return recordSignoff(options.signoff, options, cwd);
  if (options.entry && hasVerificationGrade(options.entry)) {
    throw new PrerequisiteError('Only `prospec verify record` can record a verification grade', 'Submit the judgment dimensions with `prospec verify record`');
  }
  if (options.entry?.attempt_id !== undefined || options.entry?.accepted !== undefined || options.entry?.escalation !== undefined || options.entry?.skill === 'prospec-escalation') {
    throw new PrerequisiteError('A composed entry may not carry sink-owned attempt or escalation fields', 'Use the station sink, or an explicit reasoned Manual override WARN');
  }

  // Same forgery guard as verifier_verdict: only the sign-off path writes this stamp.
  if (options.entry?.signoff_option !== undefined) {
    throw new PrerequisiteError(
      'A composed entry may not carry signoff_option — that stamp is written only by --signoff',
      'Drop the field, or record the human sign-off with `--signoff <option>`',
    );
  }
  // The stamp is provenance: it means "the sink validated a verifier report". A
  // composed entry claiming it would forge a verifier result for `prospec status`.
  for (const stamp of ['audited_plan_digest', 'signoff_plan_digest', 'verifier_kind', 'direction', 'mandatory', 'verifier_resolution'] as const) {
    if (options.entry?.[stamp] !== undefined) {
      throw new PrerequisiteError(
        `A composed entry may not carry ${stamp} — that stamp is written only by the verifier-report and sign-off paths`,
        'Drop the field; record the verifier report with `--verifier-report <file>` or the human sign-off with `--signoff`',
      );
    }
  }
  if (options.entry?.verifier_verdict !== undefined || options.entry?.audited_option !== undefined) {
    throw new PrerequisiteError(
      'A composed entry may not carry verifier_verdict or audited_option — those stamps are written only from a validated --verifier-report',
      'Drop the field, or record the verifier report itself with `--verifier-report <file>`',
    );
  }

  // The report is validated BEFORE the change is resolved or its metadata read:
  // every refusal it carries must precede any prompt and any write.
  const verifiedReport = options.verifierReport === undefined ? undefined : entryFromVerifierReport(options.verifierReport, cwd);
  const composed = verifiedReport?.entry ?? options.entry!;

  const changeName = await resolveChange(
    cwd,
    options.change,
    options.quiet,
    'Which change should this quality_log entry be appended to?',
  );

  const metadataPath = path.join(cwd, '.prospec', 'changes', changeName, 'metadata.yaml');
  const { doc, metadata, recheck: metadataCurrent } = captureChangeMetadata(metadataPath, changeName);
  const configPath = resolveConfigPath(cwd);
  const configSnapshot = captureFileInputs({ config: configPath });
  const configBytes = configSnapshot.values.config;
  const config = configBytes == null ? null : validateConfig(configBytes, configPath);
  const retryBound = resolveMaxStationRetries(config);
  const log = metadata.quality_log ?? [];
  const history = reduceEscalationHistory(log, retryBound);
  const { limit, diagnostic } = resolveMaxVerifierConfirmations(config);
  const workflowOutput = () => {
    const entries = doc.toJS().quality_log;
    const escalationHistory = reduceEscalationHistory(entries, retryBound);
    const confirmation = verifiedReport && isVerifierReportSkill(composed.skill)
      ? verifierConfirmation(entries, composed.skill, limit) : undefined;
    return {
      ...(confirmation && { confirmation }),
      ...(verifiedReport && diagnostic && { diagnostic }),
      escalationHistory,
      ...(escalationHistory.pending && {
        escalation: escalationDecision({ ...escalationHistory.pending, ordinal: escalationHistory.events.length }),
      }),
    };
  };
  const recheckMetadata = () => configSnapshot.recheck() && metadataCurrent();
  const changeDir = path.dirname(metadataPath);

  // A report warning is untrusted report data. Only this explicit composed
  // path can mint a grant, and a dedicated entry cannot become a round close.
  const hasManualMarker = options.entry?.warnings.some((warning) => warning.trimStart().startsWith(BREAK_GLASS_PREFIX));
  if (hasManualMarker) {
    const reason = manualOverrideReason(options.entry?.warnings);
    if (reason === undefined || composed.result !== 'WARN') {
      throw new PrerequisiteError('Manual override requires WARN and a nonempty reason', "Supply the human's explicit reason after Manual override:");
    }
    const station = ESCALATION_STATIONS.find((value) => value === composed.skill);
    if (station === undefined || history.pending?.station !== station) {
      throw new PrerequisiteError('No pending escalation belongs to this station', 'Read prospec status and address the current event and station');
    }
    for (const record of legacyEscalationRecords(log, retryBound)) appendQualityLogEntry(doc, {
      skill: 'prospec-escalation', date: composed.date ?? todayIso(), result: 'WARN', warnings: [], escalation: record,
    });
    const entry: NewQualityLogEntry = {
      skill: 'prospec-escalation', date: composed.date ?? todayIso(), result: 'WARN', warnings: [],
      escalation: {
        kind: 'override', event_id: history.pending.event_id, station, reason,
        grant_id: canonicalAttemptId(station, { event: history.pending.event_id, reason, position: log.length }),
      },
    };
    appendQualityLogEntry(doc, entry);
    if (!recheckMetadata()) throw new PrerequisiteError('Escalation inputs changed before grant write', 'Read status and record the reason again');
    await writeChangeMetadataDoc(metadataPath, doc, changeName);
    return { changeName, metadataPath: path.relative(cwd, metadataPath), entry, ...workflowOutput() };
  }

  let result: GateResult = composed.result;
  const warnings = [...composed.warnings];

  if (composed.skill === 'prospec-review') {
    const hasCountFlags =
      composed.criticals_found !== undefined ||
      composed.criticals_fixed !== undefined ||
      composed.majors !== undefined;

    if (hasCountFlags) {
      const reviewCountsEntries = (metadata.quality_log ?? []).filter((e) =>
        isReviewRoundCountsEntry(e),
      );
      if (reviewCountsEntries.length > 0) {
        const highestRoundEntry = reviewCountsEntries.reduce((max, curr) =>
          (curr.round ?? 0) > (max.round ?? 0) ? curr : max,
        );
        const mismatches: string[] = [];
        if (
          composed.criticals_found !== undefined &&
          composed.criticals_found !== (highestRoundEntry.criticals_found ?? 0)
        ) {
          mismatches.push(
            `criticals_found expected ${highestRoundEntry.criticals_found ?? 0} got ${composed.criticals_found}`,
          );
        }
        if (
          composed.criticals_fixed !== undefined &&
          composed.criticals_fixed !== (highestRoundEntry.criticals_fixed ?? 0)
        ) {
          mismatches.push(
            `criticals_fixed expected ${highestRoundEntry.criticals_fixed ?? 0} got ${composed.criticals_fixed}`,
          );
        }
        if (
          composed.majors !== undefined &&
          composed.majors !== (highestRoundEntry.majors ?? 0)
        ) {
          mismatches.push(
            `majors expected ${highestRoundEntry.majors ?? 0} got ${composed.majors}`,
          );
        }
        if (mismatches.length > 0) {
          warnings.push(`log_mismatch: ${mismatches.join(', ')}`);
          if (result === 'PASS') {
            result = 'WARN';
          }
        }
      }
    }
  }

  const strippedComposed = { ...composed };
  delete strippedComposed.criticals_found;
  delete strippedComposed.criticals_fixed;
  delete strippedComposed.majors;
  delete strippedComposed.round;

  const entry: NewQualityLogEntry = {
    ...(composed.skill === 'prospec-review' ? strippedComposed : composed),
    date: composed.date ?? todayIso(),
    result,
    warnings,
  };
  let beforeCommit: (() => void) | undefined;
  let observedTrigger: 'station_retry_limit_exceeded' | undefined;
  if (verifiedReport !== undefined && options.verifierReport !== undefined) {
    const inputsSnapshot = captureFileInputs({
      proposal: path.join(changeDir, 'proposal.md'), ...planVersionInputs(changeDir), tasks: path.join(changeDir, 'tasks.md'),
      report: path.resolve(cwd, options.verifierReport.path),
    });
    if (inputsSnapshot.values.report !== verifiedReport.sourceBytes) throw new PrerequisiteError('Verifier report changed after validation', 'Re-run against stable inputs');
    const values = inputsSnapshot.values;
    const pause = composed.skill === 'prospec-plan'
      ? await captureLogDirection(changeDir, cwd, config, metadata, history) : undefined;
    const direction = pause?.direction;
    const candidateFiles = metadata.scale === 'full' || entry.direction
      ? direction?.files ?? readCandidateFiles(changeDir) : null;
    if (composed.skill === 'prospec-plan') {
      entry.audited_plan_digest = planVersionDigest(values.plan ?? null, values.delta ?? null);
      if (entry.direction) {
        if (entry.direction.selected_option !== 'plan') entry.audited_option = entry.direction.selected_option;
      } else {
        const decision = parseDecision((candidateFiles ?? readCandidateFiles(changeDir)).decision);
        if (decision.state === 'valid') entry.audited_option = decision.payload.recommended_option;
      }
    }
    const candidateBytes = canonicalDigest(candidateFiles);
    const candidates = candidateFiles === null ? null : [...candidateFiles.candidates, ...(candidateFiles.decision ? [candidateFiles.decision] : [])].map(({ file, content: bytes }) => {
      if (bytes === null) return { file, content: null };
      try {
        const parsed: unknown = JSON.parse(bytes);
        if (file === DECISION_FILE && parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const semantics = { ...parsed } as Record<string, unknown>;
          delete semantics.graded_by;
          return { file, content: semantics };
        }
        return { file, content: parsed };
      } catch { return { file, content: bytes }; }
    });
    const station = composed.skill as 'prospec-plan' | 'prospec-tasks';
    const { resolveAttempt, resolution } = options.verifierReport;
    if (resolveAttempt !== undefined || resolution !== undefined) {
      if (!resolveAttempt?.trim() || !resolution?.trim()) {
        throw new PrerequisiteError('A resolution requires both --resolve-attempt and --resolution',
          'Supply the pending attempt ID and the explicit developer decision');
      }
      entry.verifier_resolution = { attempt_id: resolveAttempt, reason: resolution };
    }
    const inputs: PlanningAttemptInputs = {
      ...(entry.verifier_resolution && { resolution: entry.verifier_resolution }),
      station, report: canonicalDigest(verifiedReport.payload), warnings: entry.warnings,
      specs: { proposal: values.proposal ?? null, deltaSpec: values.delta ?? null, acceptance: metadata.acceptance ?? null },
      plan: values.plan ?? null, tasks: values.tasks ?? null,
      candidates: candidates === null ? null : canonicalDigest(candidates), maxStationRetries: retryBound,
    };
    const attemptId = canonicalAttemptId(station, inputs);
    const admission = admitEscalation(history, log, station, attemptId);
    if (admission.kind === 'refused') throw new EscalationError(
      'A new planning attempt requires current-event authorization', "Present the CLI exits and obtain the developer's decision",
      { decision: admission.decision, history, persistence: { event_persisted: false, metrics_persisted: false, artifact_persisted: false, accepted_persisted: false, grant_consumed: false } },
    );
    const checkInputs = () => {
      if (!recheckMetadata() || !inputsSnapshot.recheck() ||
          (!direction && candidateFiles !== null && canonicalDigest(readCandidateFiles(changeDir)) !== candidateBytes)) {
        throw new PrerequisiteError('Planning inputs changed before recording', 'Re-run against stable inputs');
      }
      pause?.recheck();
      direction?.recheck();
    };
    checkInputs();
    if (admission.kind === 'replay') return { changeName, metadataPath: path.relative(cwd, metadataPath), entry: admission.entry, replay: true, ...workflowOutput() };
    beforeCommit = checkInputs;
    const choice = direction?.assessment;
    if (choice?.state === 'choice') {
      throw new PrerequisiteError('A plan direction is required before verification',
        'Read prospec status and resolve the pending choice with prospec change direction');
    }
    const evidence = entry.direction;
    if (evidence || choice?.selection) {
      if (!evidence || !choice?.selection || choice.request?.request_id !== evidence.request_id ||
          choice.selection !== evidence.selected_option || values.plan == null || values.delta == null ||
          sha256(values.plan) !== evidence.plan_sha256 || sha256(values.delta) !== evidence.delta_sha256) {
        throw new PrerequisiteError('Report direction does not match the authorization or current plan files',
          'Run the plan verifier for the current request, selection, plan.md and delta-spec.md');
      }
    }
    const pending = verifierConfirmation(log, station, limit);
    if (resolveAttempt !== (pending?.halted ? pending.attemptId : undefined)) {
      throw new PrerequisiteError('A resolution must match the current verifier decision hold',
        'Only at the limit, pass --resolve-attempt <id> and --resolution <reason> with the next report');
    }
    const report = verifiedReport.payload;
    if ('fixes' in report) {
      const base = latestStampedVerifierEntry(log, station);
      const artifact = station === 'prospec-plan' ? 'plan.md' : 'tasks.md';
      if (!pending || !base?.verifier_kind || base.result === 'FAIL' ||
          base.attempt_id !== report.base_attempt_id || base.accepted?.request_id !== report.base_attempt_id ||
          forbiddenArtifacts(metadata.scale).includes(artifact)) {
        throw new PrerequisiteError('Confirmation requires mandatory corrections from the latest accepted full audit or confirmation',
          'Run a full audit at the applicable station or use its latest accepted attempt_id');
      }
      const missing = new Set(pending.mandatory);
      if (report.fixes.some(fix => !missing.delete(fix.item)) || missing.size) {
        throw new PrerequisiteError('Confirmation must address exactly the preceding mandatory corrections',
          'Include each outstanding item exactly once in fixes');
      }
      if ('tasks_sha256' in report) {
        if (values.tasks == null || sha256(values.tasks) !== report.tasks_sha256) {
          throw new PrerequisiteError('Tasks confirmation does not match tasks.md', 'Recheck the current tasks');
        }
      } else {
        if (!base.audited_plan_digest || base.direction?.request_id !== evidence?.request_id ||
            base.direction?.selected_option !== evidence?.selected_option ||
            ((metadata.scale === 'full' || evidence) && base.audited_option !== entry.audited_option) ||
            (metadata.scale === 'full' && !entry.audited_option)) {
          throw new PrerequisiteError('Plan confirmation requires a current accepted audit with the same selection',
            'Run a full audit for this direction');
        }
        if (values.plan == null || values.delta == null ||
            sha256(values.plan) !== report.plan_sha256 || sha256(values.delta) !== report.delta_sha256) {
          throw new PrerequisiteError('Plan confirmation does not match plan.md and delta-spec.md',
            'Recheck the current files and submit a fresh report');
        }
      }
    }
    entry.attempt_id = attemptId;
    entry.accepted = { request_id: attemptId };
    const trigger = planningFlawsStreak([...log, entry], station, history) >= retryBound
      ? 'station_retry_limit_exceeded' as const : null;
    observedTrigger = trigger ?? undefined;
    const records = [...legacyEscalationRecords(log, retryBound), ...escalationTransitions(history, {
      station, event_id: `retry:${attemptId}`, trigger, attempt_id: attemptId, grant: admission.grant,
    })];
    appendQualityLogEntry(doc, entry);
    for (const record of records) appendQualityLogEntry(doc, {
      skill: 'prospec-escalation', date: entry.date, result: 'WARN', warnings: [], escalation: record,
    });
  } else appendQualityLogEntry(doc, entry);
  if (!recheckMetadata()) throw new PrerequisiteError('Metadata changed before recording', 'Re-run against stable inputs');
  try { await writeChangeMetadataDoc(metadataPath, doc, changeName, { beforeCommit }); } catch (cause) {
    if (verifiedReport === undefined) throw cause;
    const published = cause instanceof MetadataWriteError && cause.details.metadata_published;
    const committedLog: NewQualityLogEntry[] = doc.toJS().quality_log;
    const additions = committedLog.slice(log.length);
    const committedHistory = published ? reduceEscalationHistory(committedLog, retryBound) : history;
    throw new EscalationError(
      `${published ? 'Planning metadata was committed, but claim cleanup failed' : 'Planning metadata was not committed'}: ${cause instanceof Error ? cause.message : String(cause)}`,
      published ? 'Inspect current metadata and its claim before retrying; the accepted attempt and any grant consumption remain committed'
        : 'Repair the write failure and retry the unchanged inputs; no attempt or grant consumption was committed',
      escalationFailureDetails(committedHistory, composed.skill as 'prospec-plan' | 'prospec-tasks', published ? undefined : observedTrigger, {
        accepted_persisted: published,
        event_persisted: published && additions.some(e => e.escalation?.kind === 'trigger'),
        grant_consumed: published && additions.some(e => e.escalation?.kind === 'consume'),
      }), cause,
    );
  }

  return {
    changeName,
    metadataPath: path.join('.prospec', 'changes', changeName, 'metadata.yaml'),
    entry,
    ...workflowOutput(),
  };
}

/**
 * Record a human plan sign-off. The metadata entry unlocks routing; decision.json
 * publishes first and is retained if the subsequent guarded metadata commit fails.
 * `plan` signs the audited plan version itself and touches no candidate file; a
 * candidate option keeps the full-scale decision binding. Both bind the entry to the
 * plan version the latest verifier report audited.
 */
async function recordSignoff(
  signoff: NonNullable<ChangeLogOptions['signoff']>,
  options: ChangeLogOptions,
  cwd: string,
): Promise<ChangeLogResult> {
  if (signoff.skill !== 'prospec-plan') {
    throw new PrerequisiteError(
      `--signoff is not defined for skill "${signoff.skill}"`,
      'Only the plan station records a sign-off: pass `--skill prospec-plan`',
    );
  }
  const option = PLAN_SIGNOFF_OPTIONS.find((o) => o === signoff.option);
  if (option === undefined) {
    throw new PrerequisiteError(
      `--signoff option "${signoff.option}" is not one of: ${PLAN_SIGNOFF_OPTIONS.join(', ')}`,
      'Name the candidate id the human selected, or `plan` for a scale that selects no candidate',
    );
  }

  const changeName = await resolveChange(
    cwd,
    options.change,
    options.quiet,
    'Which change is this plan sign-off for?',
  );
  const changeDir = path.join(cwd, '.prospec', 'changes', changeName);
  const metadataPath = path.join(changeDir, 'metadata.yaml');
  const { doc, metadata, recheck: metadataCurrent } = captureChangeMetadata(metadataPath, changeName);
  const scale = metadata.scale ?? 'standard';
  if (forbiddenArtifacts(scale).includes('plan.md')) {
    throw new PrerequisiteError(
      `scale: ${scale} has no plan, so there is nothing to sign off — nothing was written`,
      'A plan sign-off applies only to a scale whose contract includes plan.md',
    );
  }
  if (option === 'plan' && scale === 'full') {
    throw new PrerequisiteError(
      'scale: full signs a candidate option, not the plan version — nothing was written',
      'Sign off the candidates/decision.json `recommended_option` with `--signoff <option>`',
    );
  }
  // The scale, not the option, decides the way out — the same text the router names.
  const remedies = scale === 'full' ? PLAN_SIGNOFF_REMEDIES : PLAN_VERSION_SIGNOFF_REMEDIES;

  const configPath = resolveConfigPath(cwd);
  const configSnapshot = captureFileInputs({ config: configPath });
  const rawConfig = configSnapshot.values.config;
  const config = rawConfig == null ? null : validateConfig(rawConfig, configPath);
  const history = reduceEscalationHistory(metadata.quality_log, resolveMaxStationRetries(config));
  const pause = await captureLogDirection(changeDir, cwd, config, metadata, history, option === 'plan');
  const { direction } = pause;
  const choice = direction?.assessment;
  if (metadata.status === 'plan' && (choice?.state === 'choice' || metadata.plan_directions?.length)) {
    throw new PrerequisiteError('A version signature cannot grant plan direction authorization',
      'Run prospec status and follow the change direction or verification instructions');
  }
  if (choice?.state === 'choice' || choice?.selection && (choice.state !== 'complete' || choice.selection !== option)) {
    throw new PrerequisiteError('Version signature requires the completed authorized direction',
      'Verify the current version of the authorized plan and sign its selected option');
  }
  const verifierEntry = latestVerifierEntry(metadata.quality_log, 'prospec-plan', history);
  const verifier = verifierEntry === null ? null : verifierGateResultOf(verifierEntry, history.pending === null);
  if (verifier === null || verifier === 'FAIL') {
    throw new PrerequisiteError(
      verifier === null
        ? 'No plan verifier result is recorded — there is nothing to sign off yet'
        : 'The latest plan verifier result is FAIL — a plan that failed its own audit cannot be signed off',
      verifier === null
        ? 'Record the Architecture Verifier report with `prospec change log --skill prospec-plan --verifier-report <file>` first'
        : 'Revise plan.md/delta-spec.md and re-record a PASS/WARN verifier report first',
    );
  }

  // Bound to the latest verifier REPORT: a Break-Glass WARN after it overrides the
  // verdict but audited nothing, so it can never release a rewritten recommendation.
  const report = latestStampedVerifierEntry(metadata.quality_log, 'prospec-plan');
  let decision: DecisionPayload | null = null;
  let expectedCandidates: ReturnType<typeof readCandidateFiles> | null = null;
  if (option === 'plan') {
    if (report === null) {
      throw new PrerequisiteError(
        'No plan verifier report is recorded (only a Break-Glass override), so no plan version was audited — nothing was written',
        `To sign off: ${remedies}`,
      );
    }
  } else {
    const files = direction?.files ?? readCandidateFiles(changeDir);
    expectedCandidates = files;
    const set = checkCandidateSet(files.candidates, files.decision);
    if (set.decision.state !== 'valid') {
      throw new PrerequisiteError(
        set.decision.state === 'absent'
          ? `candidates/${DECISION_FILE} is missing — nothing was written`
          : `candidates/${DECISION_FILE} failed validation (${set.decision.where}) — nothing was written`,
        scale === 'full'
          ? `To sign off: ${remedies}`
          : `At scale: ${scale}, sign the audited plan version with \`--signoff plan\`; otherwise ${remedies}`,
      );
    }
    const failures = set.findings.filter((f) => f.level === 'FAIL').map((f) => f.message);
    if (failures.length > 0) {
      throw new PrerequisiteError(
        `The candidate set fails validation (${failures.join('; ')}) — nothing was written`,
        'Fix the candidate files (`prospec validate candidates` lists every failure), re-record the plan verifier, then sign off',
      );
    }
    decision = set.decision.payload;
    if ((choice?.selection ?? decision.recommended_option) !== option) {
      throw new PrerequisiteError(
        `--signoff ${option} differs from decision.json recommended_option "${decision.recommended_option}" — plan.md and the plan verifier audited the recommendation`,
        `To select ${option}: revise plan.md, delta-spec.md and decision.json for it, re-record the plan verifier (a newer verifier entry supersedes any earlier sign-off), then sign off`,
      );
    }
    if (report?.audited_option !== option) {
      throw new PrerequisiteError(
        report === null
          ? 'No plan verifier report is recorded (only a Break-Glass override), so no recommendation was audited — nothing was written'
          : report.audited_option === undefined
            ? 'The latest plan verifier report stamps no audited recommendation (decision.json was absent or not schema-valid when it was recorded, or an older CLI recorded it) — nothing was written'
            : `decision.json recommends ${option}, but the latest plan verifier report audited ${report.audited_option} — nothing was written`,
        'Re-record the plan verifier report for the current plan.md and decision.json (`prospec change log --skill prospec-plan --verifier-report <file>`), then sign off',
      );
    }
  }

  // A report recorded before the stamp existed is accepted by position, so an in-flight
  // change is never stranded on a report it cannot re-stamp.
  const planVersion = capturePlanVersion(changeDir);
  const digest = planVersion.digest;
  if (report?.audited_plan_digest !== undefined && report.audited_plan_digest !== digest) {
    throw new PrerequisiteError(
      'plan.md or delta-spec.md changed after the latest plan verifier report audited it — nothing was written',
      'Run the plan verifier on the current plan and record its new report (`prospec change log --skill prospec-plan --verifier-report <file>`), then sign off',
    );
  }
  const inputsCurrent = () => metadataCurrent() && planVersion.recheck() && configSnapshot.recheck()
    && (expectedCandidates === null || canonicalDigest(readCandidateFiles(changeDir)) === canonicalDigest(expectedCandidates));
  if (!inputsCurrent()) {
    throw new PrerequisiteError(
      'metadata.yaml, plan.md or delta-spec.md changed before the sign-off was recorded — nothing was written',
      'Re-run `prospec status`, then sign off against the current state',
    );
  }
  pause?.recheck();
  direction?.recheck();

  const decisionPath = decision === null ? undefined : path.join(changeDir, CANDIDATES_DIR, DECISION_FILE);
  let decisionPublished = false;
  const entry: NewQualityLogEntry = {
    skill: 'prospec-plan',
    date: signoff.date ?? todayIso(),
    result: 'PASS',
    warnings: signoff.notes ?? [],
    signoff_option: option satisfies PlanSignoffOption,
    signoff_plan_digest: digest,
  };
  try {
    if (decision !== null && decisionPath !== undefined) {
      const content = `${JSON.stringify({ ...decision, graded_by: 'human' }, null, 2)}\n`;
      await atomicWrite(decisionPath, content);
      decisionPublished = true;
      expectedCandidates = { ...expectedCandidates!, decision: { file: DECISION_FILE, content } };
    }
    appendQualityLogEntry(doc, entry);
    await writeChangeMetadataDoc(metadataPath, doc, changeName, { beforeCommit: () => {
      if (!inputsCurrent()) throw new PrerequisiteError('Sign-off inputs changed before metadata commit', 'Read prospec status and sign off against current inputs');
      pause?.recheck();
    } });
  } catch (cause) {
    throw new SignoffWriteError({ metadataPath, ...(decisionPath ? { decisionPath } : {}),
      decision_published: decisionPublished,
      metadata_recorded: cause instanceof MetadataWriteError && cause.details.metadata_published,
    }, cause);
  }

  return {
    changeName,
    metadataPath: path.join('.prospec', 'changes', changeName, 'metadata.yaml'),
    entry,
  };
}

/** Validate a planning verifier report and derive the quality_log entry from it.
 *  The entry carries `verifier_verdict` — the provenance stamp `prospec status`
 *  keys on, so a station's own Exit Gate entry can never pass for the verifier's. */
function entryFromVerifierReport(
  report: {
    skill: string;
    path: string;
    date?: string;
  },
  cwd: string,
): { entry: Omit<NewQualityLogEntry, 'date'> & { date?: string }; payload: PlanVerifierReport | TasksVerifierReport | PlanConfirmation | TasksConfirmation; sourceBytes: string } {
  if (!isVerifierReportSkill(report.skill)) {
    throw new PrerequisiteError(
      `--verifier-report is not defined for skill "${report.skill}"`,
      `Only these stations record a verifier report: ${Object.keys(VERIFIER_REPORT_SCHEMAS).join(', ')}. Other stations use --result/--warning`,
    );
  }
  const reportPath = path.resolve(cwd, report.path);
  if (!fs.existsSync(reportPath)) {
    throw new PrerequisiteError(
      `Verifier report not found: ${report.path}`,
      'Write the verifier report as JSON to a regular file and pass its path via --verifier-report',
    );
  }
  let json: unknown;
  let sourceBytes: string;
  try {
    sourceBytes = fs.readFileSync(reportPath, 'utf-8');
    json = JSON.parse(sourceBytes);
  } catch {
    throw new PrerequisiteError(
      `Verifier report is not valid JSON: ${report.path}`,
      'Emit a JSON object following the station verifier rubric',
    );
  }
  const parsed = VERIFIER_REPORT_SCHEMAS[report.skill].safeParse(json);
  if (!parsed.success) {
    throw new PrerequisiteError(
      `Verifier report failed validation: ${parsed.error.issues
        .map((i) => `${i.path.map(String).join('.') || '<root>'}: ${i.message}`)
        .join('; ')}`,
      `The ${report.skill} verifier report is a closed object: verdict (PASS|WARN|FLAWS), evidence, optional single-line warnings and the owning dimensions or station confirmation fields — nothing was written`,
    );
  }
  const payload = parsed.data;
  const dimensionWarnings = 'dimensions' in payload ? Object.entries(payload.dimensions)
    .filter(([, d]) => d.result !== 'PASS')
    .map(([name, d]) => `${name}: ${d.rationale}`) : [];
  return { payload, sourceBytes, entry: {
    skill: report.skill,
    result: planningVerdictToGateResult(payload.verdict),
    warnings: [...(payload.warnings ?? []), ...dimensionWarnings],
    verifier_verdict: payload.verdict,
    ...('direction' in payload && payload.direction ? { direction: payload.direction } : {}),
    verifier_kind: 'dimensions' in payload ? 'full' : 'confirmation',
    ...(payload.mandatory && { mandatory: payload.mandatory }),
    ...(report.date !== undefined ? { date: report.date } : {}),
  } };
}
