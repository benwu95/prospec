import { inspectBackfillDraft } from '../lib/backfill-draft.js';
import { resolveFullLensRounds, reviewHistory } from '../lib/review-scope.js';
import { isAiProposedPremise, readPremiseAssessment } from '../lib/premise.js';
import { readAbandonHistory } from '../lib/abandon-history.js';
import { todayIso } from '../lib/date-utils.js';
import { gradeAdvancesStatus } from '../lib/verify-grade.js';
import { hasVerificationGrade, planningFlawsStreak, verifyBelowBarStreak, reduceEscalationHistory, verifierConfirmation } from '../lib/escalation.js';
export { planningFlawsStreak, verifyBelowBarStreak } from '../lib/escalation.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  hasPlanSignoffAfterVerifier,
  isPlanSignoffEntry,
  isProvenBackfill,
  planChangedSinceVerifier,
  isReviewRoundCountsEntry,
  latestVerifierResult,
  normalizeIssueRef,
  readChangeMetadata,
} from '../lib/change-metadata.js';
import { describeEvidenceScope } from '../lib/evidence-scope.js';
import {
  readConfig,
  readWorkflowFallback,
  resolveAlwaysEscalate,
  resolveBasePaths,
  resolveMaxStationRetries,
  resolveMaxVerifierConfirmations,
  resolvePauseAt,
} from '../lib/config.js';
import { PAUSE_AT_ENV_VAR, type AlwaysEscalateCategory, type PauseStation, type ProspecConfig } from '../types/config.js';
import { isDraftableFinding } from '../lib/draftable-findings.js';
import { assessCurrentDrift } from '../lib/drift-assessment.js';
import { EVIDENCE_SCOPE, FINGERPRINT_VERSION, forbiddenArtifacts } from '../types/change.js';
import { readFileIfExists } from '../lib/fs-utils.js';
import { findUnsyncedModules, knowledgeSyncReasons } from '../lib/knowledge-sync.js';
import {
  routeChange,
  resolveNextSkill,
  resolveNextSkillPath,
  resolveSkillRoot,
} from '../lib/status-router.js';
import { projectStatusReferenceMap } from '../lib/skill-reference-map.js';
import { parseTaskLine } from '../lib/task-markers.js';
import { lastVerifyGrade } from '../lib/workflow-admission.js';
import { capturePlanDirection } from './plan-direction.js';
import {
  type ChangeRoute,
  type ChangeRouteError,
  type ChangeRouteFacts,
  type DriftSignal,
  ROUTE_TARGET_SKILLS,
  type StatusReport,
  type UnresolvedWarning,
} from '../types/status.js';

import type { DriftReport } from '../types/drift-report.js';
import { DRIFT_REPORT_FILENAME, DriftReportSchema } from '../types/drift-report.js';
import { readTestEvidenceRecord, selectionTier } from '../lib/drift-sources.js';

/**
 * `prospec status` — deterministic SDD routing over `.prospec/changes/`.
 *
 * Read-only: scans every change directory, gathers the facts the pure router
 * (`lib/status-router.ts`) consumes, and reports each in-flight change's
 * current node, next station, blocking gates and reasons. Archived changes
 * are excluded (not in flight).
 *
 * Scanner tolerance (drift-sources precedent): a malformed record is reported
 * as a named error entry and never aborts the scan — but unlike the lenient
 * drift collectors, the metadata read itself goes through the canonical
 * schema-enforced `readChangeMetadata`, converting its throw per change.
 */

export interface StatusOptions {
  cwd?: string;
  /** Environment the pause override is read from (default `process.env`). */
  env?: Readonly<Record<string, string | undefined>>;
}

export async function execute(options: StatusOptions = {}): Promise<StatusReport> {
  const cwd = options.cwd ?? process.cwd();
  const changesDir = path.resolve(cwd, '.prospec/changes');

  const changes: ChangeRoute[] = [];
  const backfillDrafts: NonNullable<StatusReport['backfillDrafts']> = [];
  const history = readAbandonHistory(cwd);
  const errors: ChangeRouteError[] = history.errors.map(({ name, error }) => ({ name, error }));

  // The next station's skill path is resolved from the project's configured
  // agents (Station Transition Protocol). Read config ONCE here and thread it into
  // collectFacts — knowledge-sync would otherwise re-read it per change it checks.
  // The router stays I/O-free.
  const config = await readConfig(cwd).catch(() => null);
  // Resolved once, outside the per-change try/catch: an invalid pause setting must
  // fail the whole command (clean state included) rather than route anything.
  const env = options.env ?? process.env;
  const fallback = config === null ? await readWorkflowFallback(cwd) : null;
  const pauseSetting = config ?? fallback?.setting;
  const fullLensRounds = resolveFullLensRounds(config);
  const { limit, diagnostic } = resolveMaxVerifierConfirmations(config);
  const configuredPause = resolvePauseAt(pauseSetting, env);
  // An unreadable config cannot narrow the categories, so it keeps every one.
  const alwaysEscalate = resolveAlwaysEscalate(pauseSetting);
  const pauseFor = (aiProposedPremise: boolean): PauseStation[] =>
    aiProposedPremise ? resolvePauseAt(pauseSetting, env, { aiProposedPremise }) : configuredPause;
  // Only disclosed when the assumption is what paused: an env override decides alone.
  const pauseAssumedBecause =
    configuredPause.includes('plan') && env[PAUSE_AT_ENV_VAR] === undefined ? (fallback?.assumedBecause ?? null) : null;
  const agentNames = config?.agents ?? [];
  // Resolves the project-file load points a station declares (the implement
  // station's conventions); null leaves them out rather than printing a token.
  const knowledgeBasePath = config
    ? path.relative(cwd, resolveBasePaths(config, cwd).knowledgePath).replace(/\\/g, '/')
    : null;

  if (fs.existsSync(changesDir)) {
    const dirs = fs
      .readdirSync(changesDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();

    for (const name of dirs) {
      const changeDir = path.join(changesDir, name);
      const metadataPath = path.join(changeDir, 'metadata.yaml');
      if (!fs.existsSync(metadataPath)) {
        if (inspectBackfillDraft(cwd, name)) backfillDrafts.push({ name, action: 'review-backfill-draft' });
        else errors.push({ name, error: 'metadata.yaml missing' });
        continue;
      }
      try {
        const { metadata } = readChangeMetadata(metadataPath, name);
        if (metadata.status === 'archived') continue;
        if (metadata.status === 'abandoned') {
          errors.push({ name, error: 'Incomplete-location error: abandoned metadata remains in the active directory; inspect its source and archive artifacts' });
          continue;
        }
        const facts = await collectFacts(changeDir, name, metadata, cwd, config, pauseFor, limit);
        const route = routeChange(facts);
        if (metadata.status === 'verified') {
          const date = metadata.quality_log?.findLast(entry =>
            hasVerificationGrade(entry) && entry.grade !== undefined && gradeAdvancesStatus(entry.grade),
          )?.date;
          const verified = Date.parse(date ?? '');
          const elapsed = Date.parse(todayIso()) - verified;
          route.archiveWaitDays = elapsed >= 0 && new Date(verified).toISOString().slice(0, 10) === date
            ? elapsed / 86_400_000 : null;
        }
        route.review = { fullLensRounds, rounds: reviewHistory(metadata.quality_log) };
        if (config?.test_evidence?.scope === 'change') {
          route.evidenceScope = describeEvidenceScope('change', metadata, {
            provenBackfill: isProvenBackfill(changeDir, metadata.scale),
          });
        }
        if (route.code === 'AWAITING_HUMAN_PLAN_SIGNOFF') {
          route.reasons.push(...signoffReasons(facts, configuredPause, alwaysEscalate));
        }
        if (
          pauseAssumedBecause !== null &&
          (route.code === 'AWAITING_HUMAN_PLAN_SIGNOFF' || route.code === 'PLAN_VERIFIER_PENDING')
        ) {
          route.reasons.push(
            `.prospec.yaml ${pauseAssumedBecause}, so the pause is assumed rather than read — fix the file (the pause then follows workflow.pause_at)`,
          );
        }
        // Identity first, and independent of the agent configuration: it is what a
        // host's own skill mechanism loads, so an unreadable or empty config costs
        // the fallback path below, never the station the agent is being sent to.
        // Enrichment runs only when the route resolves a next station (next !== null).
        // A null next — terminal archived or a HUMAN_HALT_CODES halt — fabricates
        // no nextSkill, skill path, or reference map (REQ-SERVICES-092).
        if (route.next !== null) {
          const skill = resolveNextSkill(route.next);
          if (skill) route.nextSkill = skill;
          const skillPath = resolveNextSkillPath(agentNames, route.next);
          if (skillPath) route.nextSkillPath = skillPath;
          // Additive and derived from the SAME resolution the skill path used, so a
          // row can never name a different host than the action line above it. Absent
          // — never fabricated — when the route is terminal or no agent is configured.
          const skillRoot = resolveSkillRoot(agentNames);
          if (skillRoot !== null) {
            route.nextReferenceMap = projectStatusReferenceMap(ROUTE_TARGET_SKILLS[route.next], {
              scale: facts.scale,
              skillPath: skillRoot,
              ...(knowledgeBasePath === null ? {} : { knowledgeBasePath }),
            });
          }
        }
        changes.push(route);
      } catch (err) {
        errors.push({ name, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  const isClean = changes.length === 0 && errors.length === 0 && backfillDrafts.length === 0;
  // Only nudge when the desk is clear. Under this guard nothing is in progress,
  // so nothing can be addressing a finding — which is why there is no
  // "already addressed" suppression here: it would have nothing to suppress.
  const drift = isClean ? await readDriftSignal(cwd) : undefined;

  return {
    clean: isClean,
    ...(backfillDrafts.length > 0 ? { backfillDrafts } : {}),
    verifiedCount: changes.filter(change => change.archiveWaitDays !== undefined).length,
    ...(diagnostic ? { diagnostic } : {}),
    changes,
    errors,
    ...(history.attempts.length > 0 ? { abandoned: history.attempts } : {}),
    ...(drift !== undefined ? { drift } : {}),
  };
}

/**
 * What `prospec-report.json` says about drift right now — or that it cannot say.
 *
 * Saved reports are display artifacts: compare their versioned content identity
 * and deterministic verdict payload with a current read-only assessment. Trace
 * timestamps do not define freshness; changed workflow facts do.
 */
async function readDriftSignal(cwd: string): Promise<DriftSignal | undefined> {
  const reportPath = path.join(cwd, DRIFT_REPORT_FILENAME);
  const unusable = (reason: 'unreadable' | 'stale' | 'unprovable'): DriftSignal => ({
    state: 'unusable',
    reason,
    recommendation: 'prospec check --json',
  });

  if (!fs.existsSync(reportPath)) return undefined;

  let parsed: DriftReport;
  try {
    parsed = DriftReportSchema.parse(JSON.parse(fs.readFileSync(reportPath, 'utf-8')));
  } catch {
    return unusable('unreadable');
  }

  if (!parsed.change_digest || parsed.snapshot?.fingerprint_version !== FINGERPRINT_VERSION || parsed.snapshot.scope !== EVIDENCE_SCOPE) {
    return unusable('unprovable');
  }
  try {
    const current = await assessCurrentDrift(cwd);
    if (current.snapshot.digest === null || !current.recheck()) return unusable('unprovable');
    const payload = (report: DriftReport) => JSON.stringify({
      structural: {
        ...report.structural,
        // Health finding prose is derived from the structured module facts and
        // embeds Git trace timestamps. Compare those facts, not their narration.
        findings: report.structural.findings.map((finding) =>
          finding.check === 'knowledge-health' && report.structural.knowledge_health
            ? { ...finding, detail: undefined } : finding),
      },
      test_evidence: report.test_evidence,
      semantic: report.semantic,
      summary: report.summary,
    },
      (key, value: unknown) => ['last_src_commit', 'last_readme_commit', 'last_sub_module_commit'].includes(key) ? undefined : value);
    if (current.snapshot.digest !== parsed.change_digest || payload(current.report) !== payload(parsed)) return unusable('stale');
  } catch { return unusable('unprovable'); }

  // The SAME predicate `--auto-draft` applies. Counting raw findings here would
  // name a number the recommended command then refuses to act on.
  const count = parsed.structural.findings.filter(isDraftableFinding).length;
  if (count === 0) return undefined;
  return { state: 'findings', count, recommendation: 'prospec check --auto-draft' };
}

/** Gather the on-disk facts one change's routing depends on. */
async function collectFacts(
  changeDir: string,
  name: string,
  metadata: ReturnType<typeof readChangeMetadata>['metadata'],
  cwd: string,
  config: ProspecConfig | null,
  pauseFor: (aiProposedPremise: boolean) => PauseStation[],
  maxConfirmations: number,
): Promise<ChangeRouteFacts> {
  const issue = normalizeIssueRef(metadata.issue);
  // Through the one absent-means-full mapping, by the same tier gates select by.
  const testTier = selectionTier(readTestEvidenceRecord(metadata as unknown as Record<string, unknown>)) === 'scoped' ? 'scoped' as const : undefined;
  const maxStationRetries = resolveMaxStationRetries(config);
  const escalationHistory = reduceEscalationHistory(metadata.quality_log, maxStationRetries);
  const tasksText = await readFileIfExists(path.join(changeDir, 'tasks.md'));
  const codeTasks = tasksText
    .split('\n')
    .map(parseTaskLine)
    .filter((t): t is NonNullable<typeof t> => t !== null && t.kind === 'code');

  const premise = readPremiseAssessment(changeDir, cwd).assessment;
  const scale = metadata.scale ?? 'standard';
  const pauseAtPlan = pauseFor(isAiProposedPremise(premise)).includes('plan');
  const direction = metadata.status === 'plan'
    ? capturePlanDirection(changeDir, metadata, pauseAtPlan, escalationHistory)
    : undefined;
  const { status } = metadata;
  const confirmation = (status === 'plan' || status === 'tasks') && !forbiddenArtifacts(scale).includes(`${status}.md`)
    ? verifierConfirmation(metadata.quality_log, `prospec-${status}`, maxConfirmations)
    : undefined;

  return {
    name,
    premise,
    status: metadata.status,
    scale,
    hasTasks: fs.existsSync(path.join(changeDir, 'tasks.md')),
    codeTasksTotal: codeTasks.length,
    codeTasksDone: codeTasks.filter((t) => t.checked).length,
    hasReviewProvenance: metadata.review_provenance !== undefined,
    lastVerifyGrade: lastVerifyGrade(metadata.quality_log),
    verifyBelowBarStreak: verifyBelowBarStreak(metadata.quality_log),
    lastPlanVerifierResult: latestVerifierResult(metadata.quality_log, 'prospec-plan', escalationHistory),
    planFlawsStreak: planningFlawsStreak(metadata.quality_log, 'prospec-plan', escalationHistory),
    lastTasksVerifierResult: latestVerifierResult(metadata.quality_log, 'prospec-tasks', escalationHistory),
    tasksFlawsStreak: planningFlawsStreak(metadata.quality_log, 'prospec-tasks', escalationHistory),
    maxStationRetries,
    escalationHistory,
    pauseAtPlan,
    direction: direction?.assessment,
    confirmation,
    planSignedOff: direction !== undefined &&
      hasPlanSignoffAfterVerifier(metadata.quality_log, escalationHistory, { scale, digest: direction.digest }),
    planChangedSinceVerifier: direction !== undefined && planChangedSinceVerifier(metadata.quality_log, direction.digest),
    unresolvedWarnings: unresolvedWarnings(metadata.quality_log),
    // Read where a route depends on it: before review at `implemented`, and at `verified`.
    knowledgeSyncReasons:
      metadata.status === 'verified' || (metadata.status === 'implemented' && metadata.review_provenance === undefined)
        ? knowledgeSyncReasons(await findUnsyncedModules(changeDir, metadata, cwd, config), name)
        : [],
    ...(issue === undefined ? {} : { issue }),
    ...(testTier === undefined ? {} : { testTier }),
  };
}

/** The decision context an AWAITING route carries: the categories no general delegation
 *  decides, and — when the configured pause alone would not have paused — the cause. */
function signoffReasons(
  facts: ChangeRouteFacts,
  configuredPause: readonly PauseStation[],
  alwaysEscalate: readonly AlwaysEscalateCategory[],
): string[] {
  const reasons: string[] = [];
  if (facts.pauseAtPlan && !configuredPause.includes('plan') && isAiProposedPremise(facts.premise)) {
    reasons.push('the Premise source is ai-proposed, so the plan pause applies by default (only an explicit PROSPEC_PAUSE_AT releases it)');
  }
  reasons.push(
    alwaysEscalate.length === 0
      ? 'workflow.always_escalate: none configured'
      : `workflow.always_escalate: ${alwaysEscalate.join(', ')} — a general delegation never decides these`,
  );
  return reasons;
}

/**
 * Unresolved WARNs: the latest `quality_log` entry per skill whose `result` is
 * `WARN`, expanded to one item per warning string. Mirrors `lastVerifyGrade`'s
 * last-entry-per-skill read.
 */
function unresolvedWarnings(
  qualityLog:
    | Array<{ skill: string; date: string; result: string; warnings?: string[]; round?: number; signoff_option?: string; escalation?: unknown; accepted?: unknown }>
    | undefined,
): UnresolvedWarning[] {
  if (qualityLog === undefined) return [];
  const latest = new Map<string, { date: string; result: string; warnings?: string[] }>();
  for (const entry of qualityLog) {
    // A merge-written round-counts entry is a metric, not a round record; it always
    // carries `warnings: []`, so letting it win last-per-skill would mask the round-less
    // close entry's WARN. Exclude it, mirroring the round-advance filter.
    if (isReviewRoundCountsEntry(entry) || entry.escalation !== undefined || (entry.skill === 'prospec-review' && entry.accepted !== undefined)) continue;
    // A plan sign-off is provenance, not a gate result: it must not supersede the
    // plan verifier's WARN the human signed off over.
    if (isPlanSignoffEntry(entry)) continue;
    latest.set(entry.skill, entry);
  }
  const out: UnresolvedWarning[] = [];
  for (const [skill, entry] of latest) {
    if (entry.result !== 'WARN') continue;
    for (const warning of entry.warnings ?? []) {
      out.push({ skill, warning, date: entry.date });
    }
  }
  return out;
}
