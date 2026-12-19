import * as fs from 'node:fs';
import * as path from 'node:path';
import { EscalationError, MetadataWriteError, PrerequisiteError, TestGateError } from '../types/errors.js';
import {
  ReviewFindingsInputSchema,
  ReviewFocusSchema,
  REVIEW_RESOLVED_STATUSES,
  REVIEW_MERGE_TEST_EVIDENCE_POLICY,
  hasReviewStatus,
  type ReviewFinding,
  type TestEvidenceDecision,
  type TestGateOutcome,
} from '../types/station.js';
import { atomicWrite, captureFileInputs, readFileIfExists } from '../lib/fs-utils.js';
import { admitSettlement, consumeSettlement, readTickets, delegationAttemptInputs, type DelegationSettlement } from '../lib/delegation.js';
import {
  findUnsafeBlockField,
  EVIDENCE_MARKER_PREFIX,
} from '../lib/delegated-evidence.js';
import {
  withReviewReceipt,
  reviewArtifactDigest,
  reviewInputDigest,
  parseReviewDocument,
  mergeFindingsWithActivity,
  roundCounts,
  escapedCellsFor,
  renderReviewDocument,
  parseReviewMetricsStrict,
  readTestFailureStreak,
  reduceTestFailureStreak,
  replaceReviewMetrics,
  evidenceBlocksFor,
  applyCleanReviewSentence,
  stripCleanReviewBlock,
  type ReviewRoundCounts,
  type TestFailureObservation,
} from '../lib/review-merge.js';
import {
  appendQualityLogEntry,
  appendTestGateWarning,
  parseChangeMetadata,
  writeChangeMetadataDoc,
  upsertReviewRoundEntry,
} from '../lib/change-metadata.js';
import { parseModuleMap, readModuleMapRaw } from '../lib/knowledge-reader.js';
import { refuseFocus, resolveFullLensRounds, resolveReviewRound, reviewHistory, validateFocus } from '../lib/review-scope.js';
import { resolveBasePaths, readConfig, resolveConfigPath, resolveMaxStationRetries, resolveScopedTestCommand, validateConfig } from '../lib/config.js';
import { resolveLanguageScope } from '../lib/language-policy.js';
import { stringifyYamlDocument } from '../lib/yaml-utils.js';
import { todayIso } from '../lib/date-utils.js';
import { assessCurrentTestEvidence } from '../lib/drift-assessment.js';
import { moduleAttributor, computeChangeDigest, computeDeltaSpecDigest, selectionTier } from '../lib/drift-sources.js';
import { ReviewCircuitBreaker } from '../lib/review-circuit-breaker.js';
import type { Document } from 'yaml';
import { DEFAULT_CIRCUIT_BREAKER_CONFIG, type CircuitBreakerState } from '../types/cascade.js';
import { admitEscalation, canonicalAttemptId, canonicalDigest, escalationFailureDetails, escalationTransitions, legacyEscalationRecords, projectEscalationReport, reduceEscalationHistory } from '../lib/escalation.js';
import { EVIDENCE_SCOPE, FINGERPRINT_VERSION, type ReviewAttemptInputs, type ChangeMetadata, type ReviewScope, type GateResult } from '../types/change.js';
import { canonicalizeDeclaredLenses } from '../lib/lens-yield.js';
import { resolveChange } from './change-resolver.js';

function resolveCleanReviewSentence(language: string): string {
  const norm = language.trim().toLowerCase();
  if (norm.includes('chinese') || norm.includes('中文') || norm.includes('zh')) {
    return '本輪審查未發現任何問題。';
  }
  return 'No issues were found in this review round.';
}

export interface ReviewMergeOptions {
  /** Explicit change name; resolved interactively when omitted. */
  change?: string;
  cwd?: string;
  quiet?: boolean;
  /** Path to this round's findings JSON (an array of findings). */
  findingsPath: string;
  focusPath?: string;
  /** Certified re-entry starts at 1. With no recorded round, an explicit start
   *  may use any in-loop round within the limit. Otherwise specify the current
   *  or next round, or omit to rerun the current round until it closes. */
  round?: number;
  /** Maximum allowed fix-induced ratio in round > 1 before tripping (default 0.5). */
  maxFixInducedRatio?: number;
  /** In-loop round threshold for unresolved criticals or majors. */
  maxRounds?: number;
  /** Maximum allowed oscillation flips before tripping (default 2). */
  maxFlips?: number;
  /** Lenses invoked in this round. */
  lenses?: string[];
}

/**
 * One critical of the round, reduced to what the orchestrating context needs to
 * confirm the defect exists before any fix: the claim, and the command that
 * shows it. Deliberately NOT carrying `evidence` — the prose is in review.md,
 * and keeping it out of here is the whole point of the contract.
 */
export interface ReviewCriticalDigest {
  id?: string;
  location: string;
  lens: string;
  summary: string;
  repro?: string;
}

export interface ReviewRoundStats extends ReviewRoundCounts {
  roundNumber: number;
  fixInducedRatio?: number;
}

export interface ReviewMergeResult {
  replay?: boolean;
  reviewScope?: ReviewScope;
  changeName: string;
  reviewPath: string;
  /** Cumulative table size after the merge. */
  totalRows: number;
  /** Evidence blocks the document holds after the merge. */
  evidenceBlocks: number;
  /** Incoming criticals only. Carried findings remain in the merged table. */
  criticals: ReviewCriticalDigest[];
  /** This ROUND's structured counts and metrics — the `change log` review fields. */
  round: ReviewRoundStats;
  /** Cells of this round's findings the table engine rewrote (`|` / line break). */
  escapedCells: number;
  /** Circuit breaker evaluation state (round cap, oscillation, fix-induced ratio, persistent test failure). */
  circuitBreaker?: CircuitBreakerState;
  /** How the fresh-test gate admitted this merge. */
  testGate: TestGateOutcome;
  /** How this round's review delegations settled (REQ-SERVICES-121). */
  delegation: DelegationSettlement;
}

/** What the gate's decision means for the observed failure streak. */
function observationOf(decision: TestEvidenceDecision): TestFailureObservation {
  if (decision.verdict === 'pass') return { kind: 'green' };
  if (decision.verdict === 'refuse' && decision.failedAttemptId !== undefined) {
    return { kind: 'failed', attemptId: decision.failedAttemptId };
  }
  return { kind: 'none' };
}

function sameExemption(a: TestEvidenceDecision, b: TestEvidenceDecision): boolean {
  return a.verdict === 'exempt' && b.verdict === 'exempt' && a.exemption === b.exemption && a.reason === b.reason;
}

/**
 * `prospec review merge` — deterministic bookkeeping for the cumulative
 * review.md table. The reviewer supplies the round's findings as JSON (their
 * judgment, including cross-round identity via `id`); the merge, severity max,
 * carry-forward, and rendering are mechanical (lib/review-merge).
 */
export async function execute(options: ReviewMergeOptions): Promise<ReviewMergeResult> {
  const cwd = options.cwd ?? process.cwd();
  const changeName = await resolveChange(
    cwd,
    options.change,
    options.quiet,
    'Which change does this review round belong to?',
  );
  const settlement = admitSettlement(path.join(cwd, '.prospec', 'changes', changeName), 'review');

  const changeDir = path.join(cwd, '.prospec', 'changes', changeName);
  const configPath = resolveConfigPath(cwd);
  const inputSnapshot = captureFileInputs({
    findings: options.findingsPath, config: configPath,
    ...(options.focusPath !== undefined && { focus: options.focusPath }),
    proposal: path.join(changeDir, 'proposal.md'), deltaSpec: path.join(changeDir, 'delta-spec.md'),
  });
  const configBytes = inputSnapshot.values.config;
  const parsedConfig = configBytes == null ? null : validateConfig(configBytes, configPath);
  const prefix = resolveFullLensRounds(parsedConfig);
  const retryBound = resolveMaxStationRetries(parsedConfig);
  // Review merge alone accepts scoped evidence (REQ-LIB-118); a refusal then
  // names the scoped re-record beside the full one.
  const scopedAvailable = parsedConfig !== null && resolveScopedTestCommand(parsedConfig) !== null;
  // Consuming a ticket changes its lifecycle fields, not the delegated input.
  const delegationInputs = () => canonicalDigest(delegationAttemptInputs(readTickets(changeDir, 'settle'), 'review'));
  const delegationDigest = delegationInputs();
  const focus = options.focusPath === undefined ? undefined : (() => {
    let raw: unknown;
    try { raw = JSON.parse(inputSnapshot.values.focus ?? ''); }
    catch { return refuseFocus('missing or invalid --focus JSON'); }
    const parsed = ReviewFocusSchema.safeParse(raw);
    if (!parsed.success) refuseFocus(`invalid --focus declaration (${parsed.error.issues.map(i => i.path.join('.')).join(', ')})`);
    if (!parsedConfig) refuseFocus('missing project configuration');
    const { knowledgePath } = resolveBasePaths(parsedConfig, cwd);
    const map = readModuleMapRaw(knowledgePath);
    if (map === null) refuseFocus('missing module-map.yaml');
    let modules;
    try { modules = parseModuleMap(map, cwd); }
    catch { return refuseFocus('invalid module-map.yaml'); }
    return {
      data: parsed.data, attribute: moduleAttributor(modules, 'unique'),
      digest: canonicalDigest({ focus: parsed.data, map }),
      recheck: () => readModuleMapRaw(knowledgePath) === map,
    };
  })();
  const inputsStable = () => inputSnapshot.recheck() && delegationInputs() === delegationDigest &&
    (!focus || focus.recheck());

  if (!fs.existsSync(options.findingsPath)) {
    throw new PrerequisiteError(
      `Findings file not found: ${options.findingsPath}`,
      'Write this round\'s findings as a JSON array and pass its path via --findings',
    );
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(inputSnapshot.values.findings ?? '');
  } catch {
    throw new PrerequisiteError(
      `Findings file is not valid JSON: ${options.findingsPath}`,
      'Emit the findings as a JSON array of {id?, location, severity, lens, status?, summary}',
    );
  }
  const parsed = ReviewFindingsInputSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new PrerequisiteError(
      `Findings failed validation: ${parsed.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ')}`,
      'Each finding needs location, severity (minor|major|critical), lens, and summary; a critical also needs repro, and repro/evidence need id',
    );
  }
  const findings: ReviewFinding[] = parsed.data;

  // Refuse BEFORE the first byte. Both halves of an evidence block are written
  // to review.md as raw lines — the prose AND the `id` that anchors it — so a
  // marker in either re-parses as structure and the document comes back
  // different than it went in. The guard therefore runs over the block as it
  // will be rendered, not over `evidence` alone: an earlier version checked only
  // the prose on the false premise that "the relayed fields land inside table
  // cells", and a crafted id duly forged a second block under another finding's
  // anchor, which last-wins parsing adopted in place of the genuine evidence.
  for (const f of findings) {
    if (f.id === undefined) continue;
    const unsafe = findUnsafeBlockField({ key: f.id, body: f.evidence ?? '' });
    if (unsafe !== undefined) {
      throw new PrerequisiteError(
        `Finding ${f.id} carries \`${EVIDENCE_MARKER_PREFIX}\` (or a line break) in its ${unsafe === 'key' ? 'id' : 'evidence'} — that marker is review.md's own block grammar`,
        `Remove or rephrase it in that finding's ${unsafe === 'key' ? 'id' : 'evidence'}; review.md was left untouched`,
      );
    }
  }

  const reviewPath = path.join(cwd, '.prospec', 'changes', changeName, 'review.md');
  const metadataPath = path.join(cwd, '.prospec', 'changes', changeName, 'metadata.yaml');
  let metadata: ChangeMetadata | undefined;
  let metadataDoc: Document | undefined;
  let metadataBytes: Buffer | undefined;
  if (fs.existsSync(metadataPath)) {
    try {
      metadataBytes = fs.readFileSync(metadataPath);
      const read = parseChangeMetadata(metadataBytes.toString('utf8'), metadataPath, changeName);
      metadata = read.metadata;
      metadataDoc = read.doc;
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }

  const existingContent = await readFileIfExists(reviewPath);
  // Strict: a duplicate or malformed metrics comment is refused before the first
  // byte — a corrupt streak must never read as zero.
  const docMetrics = parseReviewMetricsStrict(existingContent);
  const { rows } = parseReviewDocument(existingContent);

  const log = metadata?.quality_log ?? [];
  const latest = log.findLast(entry => entry.skill === 'prospec-review' && entry.accepted);
  const receipt = docMetrics.receipt;
  const accepted = receipt && latest?.attempt_id === receipt.attempt_id ? latest.accepted : undefined;
  const recordedScopes = reviewHistory(log);
  // A pending artifact can be ahead of metadata until its matching request repairs it.
  if ((accepted || !receipt) && canonicalDigest(recordedScopes) !== canonicalDigest(docMetrics.scopes ?? [])) {
    throw new PrerequisiteError('Review scope history differs from the recorded rounds',
      'Restore the last CLI-written review.md and metadata.yaml before retrying');
  }
  const provenanceDigest = metadata?.review_provenance?.attempt_id ?? metadata?.review_provenance?.digest;
  const { loopBase, loopClosedSinceLastMerge, finalRoundNumber, inLoopRound, sameRound, previous } =
    resolveReviewRound(docMetrics, rows, log, provenanceDigest, options.round, options.maxRounds);
  if (receipt && !accepted && !sameRound) {
    throw new PrerequisiteError('Review receipt has no matching latest acceptance',
      'Repair the pending merge with its original request before opening another full round');
  }
  const baseRound = loopBase + 1;
  // Test gate (REQ-LIB-080 / REQ-CLI-028) — after every pre-existing input and
  // round refusal (those write nothing), before any merge. The TARGET's live
  // facts decide; a refusal's only permitted write is the bounded test-failure
  // metrics splice (REQ-SERVICES-098/086), never a findings merge.
  const breaker = new ReviewCircuitBreaker({
    maxReviewRounds: options.maxRounds,
    maxOscillationFlips: options.maxFlips,
    maxFixInducedRatio: options.maxFixInducedRatio,
  });
  const threshold = breaker.getMaxConsecutiveTestFailures();
  let assessment = await assessCurrentTestEvidence(cwd, changeName, REVIEW_MERGE_TEST_EVIDENCE_POLICY);
  const decision = assessment.decision;
  const streak = readTestFailureStreak(docMetrics);
  const nextStreak = reduceTestFailureStreak(streak, observationOf(decision), threshold);
  breaker.setTestFailureStreak(nextStreak);

  const reviewBytesStable = (): boolean => (fs.existsSync(reviewPath) ? fs.readFileSync(reviewPath, 'utf8') : '') === existingContent;
  const metadataBytesStable = (): boolean =>
    metadataBytes === undefined ? !fs.existsSync(metadataPath) : fs.existsSync(metadataPath) && metadataBytes.equals(fs.readFileSync(metadataPath));
  const unstable = (warningRecorded: boolean): TestGateError =>
    new TestGateError({
      changeName,
      entrance: 'review merge', scopedAvailable,
      reason: 'test evidence, configuration, metadata or review.md changed before the write — nothing further was written',
      warningRecorded,
    });

  const history = reduceEscalationHistory(log, retryBound);
  if (decision.verdict === 'refuse') {
    if (!inputsStable() || !assessment.recheck() || !reviewBytesStable() || !metadataBytesStable()) throw unstable(false);
    // A red suite observes only the test axis; it never re-merges old findings.
    const blocked = breaker.checkCircuitBreaker();
    const trigger = blocked.escalationReport?.type;
    const streakChanged =
      nextStreak.consecutiveTestFailures !== streak.consecutiveTestFailures ||
      nextStreak.testFailureAttemptIds.join('\0') !== streak.testFailureAttemptIds.join('\0');
    let persistedHistory = history;
    let eventPersisted = false;
    let metricsPersisted = false;
    const refusal = (reason: string, cause?: unknown, unpersistedObservation = false): TestGateError => {
      const details = escalationFailureDetails(persistedHistory, 'prospec-review', unpersistedObservation ? trigger : undefined, {
        event_persisted: eventPersisted, metrics_persisted: metricsPersisted,
      });
      if (blocked.escalationReport && details.decision) {
        blocked.escalationReport = projectEscalationReport(blocked.escalationReport, details.decision);
      }
      return new TestGateError({ changeName, entrance: 'review merge', scopedAvailable, reason, cause,
        ...(blocked.tripped ? { circuitBreaker: blocked } : {}), escalation: details });
    };
    if (trigger) {
      const samePending = history.pending?.station === 'prospec-review' && history.pending.trigger === trigger;
      const eventId = samePending ? history.pending!.event_id : `review:test:${canonicalDigest(nextStreak.testFailureAttemptIds)}`;
      const records = [...legacyEscalationRecords(log, retryBound), ...escalationTransitions(history, {
        station: 'prospec-review', event_id: eventId, trigger, attempt_id: '',
      })];
      const entries = records.map(escalation => ({ skill: 'prospec-escalation', date: todayIso(), result: 'WARN' as const, warnings: [], escalation }));
      if (entries.length > 0) {
        // Event persistence precedes every metrics write. A failed event cannot
        // claim an ordinal/grant target or advance the failure observation.
        if (!metadataDoc) throw refusal('metadata.yaml unavailable for escalation', undefined, true);
        for (const entry of entries) appendQualityLogEntry(metadataDoc, entry);
        try { await writeChangeMetadataDoc(metadataPath, metadataDoc, changeName); }
        catch (cause) {
          eventPersisted = cause instanceof MetadataWriteError && cause.details.metadata_published;
          if (eventPersisted) persistedHistory = reduceEscalationHistory([...log, ...entries], retryBound);
          throw refusal(`Escalation event publication incomplete: ${cause instanceof Error ? cause.message : String(cause)}`, cause, !eventPersisted);
        }
        persistedHistory = reduceEscalationHistory([...log, ...entries], retryBound);
        eventPersisted = true;
        metadataBytes = Buffer.from(stringifyYamlDocument(metadataDoc));
        // The prior assessment fenced the old metadata. Re-obtain it only after
        // checking the exact bytes this writer produced, then compare live facts.
        if (!inputsStable() || !metadataBytesStable() || !reviewBytesStable()) throw refusal('inputs changed after the escalation event; metrics were not written');
        const previousFacts = canonicalDigest(assessment.facts);
        try { assessment = await assessCurrentTestEvidence(cwd, changeName, REVIEW_MERGE_TEST_EVIDENCE_POLICY); }
        catch (cause) { throw refusal('test evidence revalidation failed after the escalation event', cause); }
        if (canonicalDigest(assessment.facts) !== previousFacts) throw refusal('test evidence changed after the escalation event; metrics were not written');
      } else eventPersisted = true;
    }
    if (!inputsStable() || !assessment.recheck() || !reviewBytesStable() || !metadataBytesStable()) throw refusal('inputs changed before the metrics write');
    if (streakChanged) {
      try { await atomicWrite(reviewPath, replaceReviewMetrics(existingContent, nextStreak)); metricsPersisted = true; }
      catch (cause) {
        if (!trigger) throw cause;
        throw refusal(`Metrics write failed: ${cause instanceof Error ? cause.message : String(cause)}`, cause);
      }
    }
    throw refusal(decision.reason);
  }

  // Only the repository policy shares a digest across review and tests.
  const identity = assessment.facts.currentIdentity;
  const fullScope = identity?.scope === EVIDENCE_SCOPE && identity.fingerprintVersion === FINGERPRINT_VERSION;
  const reviewDigest = () => reviewInputDigest(
    assessment.scopedReview ? assessment.scopedReview.digest
      : fullScope ? assessment.facts.currentDigest : computeChangeDigest(cwd),
    computeDeltaSpecDigest(changeDir), inputSnapshot.values.deltaSpec != null, assessment.scopedReview?.identity,
  );
  if (assessment.scopedReview?.digest === null) {
    throw new PrerequisiteError(
      `Review scope is unprovable: ${assessment.scopedReview.reason ?? 'change inputs unavailable'}`,
      'Restore the configured base and inputs before merging review',
    );
  }
  const causalInputs: ReviewAttemptInputs = {
    station: 'prospec-review', round: finalRoundNumber, baseRound,
    findings: canonicalDigest({ findings, lenses: options.lenses ?? null, ...(focus && { focusDigest: focus.digest }) }),
    specs: { proposal: inputSnapshot.values.proposal ?? null, deltaSpec: inputSnapshot.values.deltaSpec ?? null, acceptance: metadata?.acceptance ?? null },
    breakerConfig: canonicalDigest({ config: parsedConfig, maxRounds: options.maxRounds ?? null, maxFlips: options.maxFlips ?? null, maxFixInducedRatio: options.maxFixInducedRatio ?? null, retryBound }),
    testEvidence: canonicalDigest(assessment.facts), reviewInputDigest: reviewDigest(),
    delegation: delegationDigest, priorState: '',
  };
  const requestId = canonicalDigest(causalInputs);
  const priorAccepted = log.find(entry => entry.skill === 'prospec-review' && entry.accepted?.request_id === requestId);
  const artifactDigest = reviewArtifactDigest(existingContent);
  const artifactMatches = receipt?.request_id === requestId && receipt.artifact_digest === artifactDigest;
  // A matching artifact receipt owns the causal base, even when an older
  // acceptance shares this request. Only a different request may replay that
  // older acceptance without replacing the current artifact.
  const baseDigest = artifactMatches ? receipt.base_digest : artifactDigest;
  const attemptId = receipt?.request_id !== requestId && priorAccepted?.attempt_id !== undefined
    ? priorAccepted.attempt_id
    : canonicalAttemptId('prospec-review', { ...causalInputs, priorState: baseDigest });
  const admission = admitEscalation(history, log, 'prospec-review', attemptId);
  if (admission.kind === 'refused') throw new EscalationError(
    'A new review attempt requires current-event authorization', 'Present the CLI exits and obtain the developer decision',
    escalationFailureDetails(history, 'prospec-review'),
  );
  const replay = admission.kind === 'replay';
  const repair = artifactMatches && receipt.attempt_id === attemptId && !replay;
  if (!replay && !repair) {
    if (sameRound) {
      if (!previous || !accepted?.review_input_digest || accepted.review_input_digest !== causalInputs.reviewInputDigest) {
        throw new PrerequisiteError('Same-round correction requires the original accepted review inputs and scope',
          'Open a new full round for changed or unknown inputs within the loop limit');
      }
      if ((previous?.mode === 'focused' ? previous.focus_digest : undefined) !== focus?.digest) {
        refuseFocus('a same-round correction must keep the original scope and declaration');
      }
    } else if (focus) {
      if (!accepted || accepted.artifact_digest !== artifactDigest ||
          accepted.request_id !== receipt?.request_id || accepted.base_digest !== receipt.base_digest || receipt.artifact_digest !== artifactDigest) {
        refuseFocus('the preceding review must match its accepted receipt and scope history');
      }
      validateFocus(focus.data, docMetrics.scopes ?? [], loopBase, prefix, rows, findings, focus.attribute);
    }
  }
  const mergeInputsStable = () => inputsStable() && assessment.recheck() && metadataBytesStable() &&
    reviewDigest() === causalInputs.reviewInputDigest;
  const requireStableInputs = (warning: boolean) => {
    if (!mergeInputsStable() || !reviewBytesStable()) throw unstable(warning);
  };
  requireStableInputs(false);

  // Exemption: the WARN lands FIRST through the metadata owner, then the facts are
  // re-assessed and the review bytes re-read; a refusal after that point keeps the
  // truthful warning (the one disclosed metadata exception) and writes nothing else.
  let testGate: TestGateOutcome = { verdict: 'pass', warningRecorded: false, ...(decision.verdict === 'pass' && decision.reuse ? { reuse: decision.reuse } : {}),
    ...(decision.verdict === 'pass' && selectionTier(assessment.facts) === 'scoped' ? { tier: 'scoped' as const } : {}) };
  if (decision.verdict === 'exempt' && !replay) {
    // An exemption ALWAYS persists its WARN: `assessCurrentTestEvidence` above
    // refuses an unreadable target record, so a document is always in hand here.
    // Asserting that keeps "no exemption merges without its audit trail" a
    // structural guarantee rather than a fall-through branch that would merge
    // with no `tests: not-adjudicated` entry at all.
    if (metadataDoc === undefined || metadata === undefined) {
      throw new PrerequisiteError(
        `metadata.yaml for change "${changeName}" is unavailable for the test-gate exemption warning`,
        `Restore .prospec/changes/${changeName}/metadata.yaml — an exemption is recorded in metadata or it is not granted`,
      );
    }
    const warningRecorded = appendTestGateWarning(metadataDoc, metadata, 'review merge', decision.reason);
    if (warningRecorded) {
      requireStableInputs(false);
      try { await writeChangeMetadataDoc(metadataPath, metadataDoc, changeName, { beforeCommit: () => requireStableInputs(false) }); }
      catch (cause) {
        if (!(cause instanceof MetadataWriteError) || !cause.details.metadata_published) throw cause;
        throw new TestGateError({ changeName, entrance: 'review merge', scopedAvailable,
          reason: cause instanceof Error ? cause.message : String(cause),
          warningRecorded: true, cause });
      }
      metadataBytes = Buffer.from(stringifyYamlDocument(metadataDoc));
      if (!metadataBytesStable()) throw unstable(true);
      try {
        assessment = await assessCurrentTestEvidence(cwd, changeName, REVIEW_MERGE_TEST_EVIDENCE_POLICY);
      } catch (err) {
        throw new TestGateError({
          changeName,
          entrance: 'review merge', scopedAvailable,
          reason: `revalidation after the exemption warning failed: ${err instanceof Error ? err.message : String(err)}`,
          warningRecorded: true,
        });
      }
      if (!sameExemption(decision, assessment.decision) ||
          canonicalDigest(assessment.facts) !== causalInputs.testEvidence || !reviewBytesStable()) throw unstable(true);
    }
    testGate = { verdict: 'exempt', exemption: decision.exemption, reason: decision.reason, warningRecorded };
  }
  if (decision.verdict === 'exempt' && replay) testGate = { verdict: 'exempt', exemption: decision.exemption, reason: decision.reason, warningRecorded: false };
  const warningRecorded = testGate.warningRecorded;

  const { rows: merged, activity } = mergeFindingsWithActivity(rows, findings, finalRoundNumber);
  // The receipt already includes this payload's intermediate transitions. Reapplying
  // them to the resulting table could invent a reopen during artifact-only repair.
  const roundActivity = artifactMatches ? docMetrics.roundActivity
    : docMetrics.round === finalRoundNumber ? (activity || docMetrics.roundActivity)
    : activity;

  const trials: Record<string, (boolean | undefined)[]> = loopClosedSinceLastMerge
    ? {}
    : { ...(docMetrics.trials ?? {}) };
  const slot = Math.max(0, inLoopRound - 1);
  for (const f of findings) {
    if (!f.id) continue;
    const passed = hasReviewStatus(REVIEW_RESOLVED_STATUSES, f.status);
    const history = [...(trials[f.id] ?? [])];
    history[slot] = passed;
    trials[f.id] = history;
  }

  // Evaluate Circuit Breaker
  breaker.setReviewRound(inLoopRound);
  for (const [sig, hist] of Object.entries(trials)) {
    for (const passed of hist) {
      if (passed !== undefined) {
        breaker.recordTrial(sig, passed);
      }
    }
  }
  const circuitBreaker = breaker.checkCircuitBreaker({
    round: inLoopRound,
    findings: merged,
    roundActivity,
    baseRound,
  });

  const hasUnresolvedCritical = merged.some(
    (f) => f.severity === 'critical' && !hasReviewStatus(REVIEW_RESOLVED_STATUSES, f.status),
  );
  const hasCarriedMajor = merged.some(
    (f) => f.severity === 'major' && !hasReviewStatus(REVIEW_RESOLVED_STATUSES, f.status),
  );
  const preserveStop = sameRound && previous?.major_stop && hasCarriedMajor;
  const limit = preserveStop ? previous.limit : options.maxRounds ?? DEFAULT_CIRCUIT_BREAKER_CONFIG.maxReviewRounds;
  const basis = {
    in_loop: inLoopRound, limit, prefix: sameRound && previous ? previous.prefix : prefix,
    major_stop: preserveStop || (hasCarriedMajor && !hasUnresolvedCritical && inLoopRound >= limit),
  };
  const scope: ReviewScope | undefined = sameRound && !previous ? undefined : focus ? {
    ...basis, mode: 'focused', files: focus.data.changes.length,
    companions: focus.data.companions.length, focus_digest: focus.digest,
  } : { ...basis, mode: 'full' };
  const scopes = scope === undefined ? undefined : [...(docMetrics.scopes ?? []).filter(r => r.round !== finalRoundNumber),
    { round: finalRoundNumber, ...scope }];
  const trigger = circuitBreaker.escalationReport?.type;
  const writeFailure = (cause: unknown, artifactPersisted: boolean, metadataPublished = false): Error => {
    const message = cause instanceof Error ? cause.message : String(cause);
    const committedLog: ChangeMetadata['quality_log'] = metadataDoc?.toJS().quality_log;
    const additions = committedLog?.slice(log.length) ?? [];
    const persistedHistory = metadataPublished ? reduceEscalationHistory(committedLog, retryBound) : history;
    const details = escalationFailureDetails(persistedHistory, 'prospec-review', metadataPublished ? undefined : trigger, {
      artifact_persisted: artifactPersisted, accepted_persisted: metadataPublished,
      event_persisted: metadataPublished && additions.some(e => e.escalation?.kind === 'trigger'),
      grant_consumed: metadataPublished && additions.some(e => e.escalation?.kind === 'consume'),
    });
    return warningRecorded
      ? new TestGateError({ changeName, entrance: 'review merge', scopedAvailable, reason: message, warningRecorded: true, escalation: details, cause })
      : new EscalationError(message, 'Re-run with the unchanged receipt and current-event authorization', details, cause);
  };

  const combinedLenses =
    options.lenses === undefined
      ? docMetrics.lenses
      : canonicalizeDeclaredLenses([...(docMetrics.lenses ?? []), ...options.lenses]);

  // Pre-write fence: the verdict, the target's metadata and review.md must be the
  // ones observed. After an exemption WARN the assessment is the re-obtained one.
  requireStableInputs(warningRecorded);
  // Strip any stale clean-review block carried in `existingContent` before re-rendering:
  // renderReviewDocument carries the below-evidence region forward, so a prior 0-finding
  // round's sentence would otherwise persist into this round when it has findings.
  let rendered = renderReviewDocument(stripCleanReviewBlock(existingContent), merged, changeName, {
      round: finalRoundNumber,
      scopes,
      roundActivity,
      loopBase,
      provenanceDigest: provenanceDigest ?? docMetrics.provenanceDigest,
      lenses: combinedLenses && combinedLenses.length > 0 ? combinedLenses : undefined,
      trials,
      // A green merge clears the streak (rendered as absent); an exemption carries
      // the observed streak forward untouched — it never resets it.
      consecutiveTestFailures: nextStreak.consecutiveTestFailures,
      testFailureAttemptIds: nextStreak.testFailureAttemptIds,
    });
  // The clean sentence tracks the CURRENT table: a 0-row round writes it, and any
  // round WITH findings strips a stale one left by an earlier clean round — otherwise
  // a clean→dirty re-entry leaves "no issues found" above a real finding row.
  let cleanSentence: string | undefined;
  if (merged.length === 0) {
    const config = await readConfig(cwd);
    const scope = resolveLanguageScope(config, cwd);
    cleanSentence = resolveCleanReviewSentence(scope.language);
  }
  rendered = applyCleanReviewSentence(rendered, cleanSentence);
  rendered = withReviewReceipt(rendered, {
    request_id: requestId, attempt_id: attemptId, base_digest: baseDigest, artifact_digest: reviewArtifactDigest(rendered),
  });
  requireStableInputs(warningRecorded);
  if (!replay) {
    try {
      if (!artifactMatches) await atomicWrite(reviewPath, rendered, { beforeRename: () => requireStableInputs(warningRecorded) });
    } catch (err) {
      throw writeFailure(err, false);
    }

    // Counts entry persistence: round-keyed quality_log entry written by the CLI at merge time.
    const roundResult: GateResult =
      hasUnresolvedCritical || hasCarriedMajor || circuitBreaker?.tripped ? 'WARN' : 'PASS';

    const acceptanceStable = () => mergeInputsStable() &&
      fs.readFileSync(reviewPath, 'utf8') === (artifactMatches ? existingContent : rendered);
    if (!acceptanceStable()) throw writeFailure(unstable(warningRecorded), true);

    if (metadataDoc === undefined) {
      throw new PrerequisiteError(
        `metadata.yaml for change "${changeName}" is unavailable`,
        `Restore .prospec/changes/${changeName}/metadata.yaml — a review round requires metadata.yaml`,
      );
    }
    // A newer accepted judgment supersedes the paired certification even on identical inputs.
    // The metrics retain the loop anchor, including on artifact-only repair.
    if (metadata?.review_provenance) {
      metadataDoc.delete('review_provenance');
      metadataDoc.delete('delta_spec_provenance');
    }

    const counts = roundCounts(findings);
    try {
      upsertReviewRoundEntry(metadataDoc, {
        skill: 'prospec-review',
        date: todayIso(),
        result: roundResult,
        warnings: [],
        round: finalRoundNumber,
        review_scope: scope,
        criticals_found: counts.criticals_found,
        criticals_fixed: counts.criticals_fixed,
        majors: counts.majors,
      });
    } catch (err) {
      throw writeFailure(err, true);
    }

    appendQualityLogEntry(metadataDoc, {
      skill: 'prospec-review', date: todayIso(), result: roundResult, warnings: [], attempt_id: attemptId,
      accepted: {
        request_id: requestId, base_digest: baseDigest, artifact_digest: artifactMatches ? artifactDigest : reviewArtifactDigest(rendered),
        review_input_digest: causalInputs.reviewInputDigest,
      },
    });

    const records = [...legacyEscalationRecords(log, retryBound), ...escalationTransitions(history, {
      station: 'prospec-review', event_id: `review:${finalRoundNumber}`, trigger: trigger ?? null,
      attempt_id: attemptId, grant: admission.kind === 'accept' ? admission.grant : undefined,
    })];
    const eventEntries = records.map(escalation => ({ skill: 'prospec-escalation', date: todayIso(), result: 'WARN' as const, warnings: [], escalation }));
    for (const entry of eventEntries) appendQualityLogEntry(metadataDoc, entry);

    try {
      await writeChangeMetadataDoc(metadataPath, metadataDoc, changeName, {
        beforeCommit: () => { if (!acceptanceStable()) throw unstable(warningRecorded); },
      });
    } catch (err) {
      throw writeFailure(err, true, err instanceof MetadataWriteError && err.details.metadata_published);
    }

    if (circuitBreaker.escalationReport) {
      const persistedHistory = reduceEscalationHistory([...log, ...eventEntries], retryBound);
      circuitBreaker.escalationReport = projectEscalationReport(circuitBreaker.escalationReport, {
        station: 'prospec-review', event_id: `review:${finalRoundNumber}`, ordinal: persistedHistory.events.length,
      });
    }

  }

  if (replay && circuitBreaker.escalationReport) {
    const event = history.events.find(event => event.event_id === `review:${finalRoundNumber}`);
    circuitBreaker.escalationReport = projectEscalationReport(circuitBreaker.escalationReport, {
      station: 'prospec-review', event_id: event?.event_id ?? null, ordinal: history.events.length,
    });
  }

  return {
    ...(replay ? { replay: true } : {}),
    reviewScope: replay ? log.findLast(entry => entry.skill === 'prospec-review' &&
      entry.round === finalRoundNumber)?.review_scope : scope,
    changeName,
    reviewPath: path.join('.prospec', 'changes', changeName, 'review.md'),
    totalRows: replay ? rows.length : merged.length,
    evidenceBlocks: evidenceBlocksFor(replay ? rows : merged).length,
    criticals: findings
      .filter((f) => f.severity === 'critical')
      .map((f) => ({
        id: f.id,
        location: f.location,
        lens: f.lens,
        summary: f.summary,
        repro: f.repro,
      })),
    round: {
      ...roundCounts(findings),
      roundNumber: finalRoundNumber,
      fixInducedRatio: circuitBreaker?.fixInducedRatio,
    },
    escapedCells: escapedCellsFor(merged, findings),
    circuitBreaker,
    testGate,
    delegation: await consumeSettlement(path.join(cwd, '.prospec', 'changes', changeName), settlement),
  };
}
