import { z } from 'zod';
import { isNormalizedProjectPath } from './config.js';
import { EvidenceScopeSchema, type TestEvidenceExemption } from './evidence-scope.js';
import type { TestInputState } from './drift-report.js';
import {
  CANDIDATE_IDS,
  CHANGE_SCALES,
  DIMENSION_ADJUDICATORS,
  DIMENSION_GRADED_BY,
  DIMENSION_RESULTS,
  PLANNING_VERDICTS,
  PLAN_DECISION_OPTIONS,
  AcceptanceScenarioSchema,
  DirectionEvidenceSchema,
  type DimensionResult,
  type GateResult,
  type TestEvidenceIdentity,
  type TestEvidenceReuse,
  type RecordedTestTier,
  type TestTier,
} from './change.js';

export type { DimensionResult };
export type JudgmentDimensionVerdict = DimensionResult;

/**
 * Station I/O contracts for the cli-first delegation commands (issue #107).
 *
 * Skills supply judgment output (findings, lessons, dimension verdicts) as
 * structured input; the CLI performs the deterministic bookkeeping. These
 * schemas are the boundary: everything they model is LLM judgment, everything
 * downstream of a successful parse is mechanical.
 */

// --- review merge (`prospec review merge`) ---

/** Review finding severities, weakest → strongest; the merge takes the max. */
export const REVIEW_SEVERITIES = ['minor', 'major', 'critical'] as const;
export type ReviewSeverity = (typeof REVIEW_SEVERITIES)[number];

/** Canonical review finding status groups. */
export const REVIEW_DISMISSED_STATUSES = ['not-found', 'dropped', 'invalid'] as const;
export const REVIEW_RESOLVED_STATUSES = [
  'fixed',
  'verified',
  ...REVIEW_DISMISSED_STATUSES,
] as const;
export const REVIEW_CONFIRMED_STATUSES = ['confirmed', 'fixed', 'verified'] as const;

export function normalizeReviewStatus(status: string | undefined | null): string {
  return (status ?? 'open').trim().toLowerCase();
}

export function hasReviewStatus(
  set: readonly string[],
  status: string | undefined | null,
): boolean {
  return set.includes(normalizeReviewStatus(status));
}

/**
 * Ceilings on the fields a delegated reviewer or grader RELAYS back to the
 * orchestrating context. `evidence` is deliberately absent from this set: it is
 * written to the artifact (`review.md`, `verify.md`) by the CLI and never
 * returned, so no length of it costs the orchestrator anything — which is why
 * an over-long `summary` is a refusal rather than a style note, and the fix is
 * always "move the prose into `evidence`".
 *
 * `id` and `lens` are in the set for a reason the first version of it missed:
 * both are printed into the round digest the orchestrating agent reads and acts
 * on, and `id` is additionally emitted as a RAW LINE — it anchors the evidence
 * block. Left unbounded and multi-line they let a finding forge digest lines
 * (including a fabricated `repro:` the review loop is told to run) and forge a
 * second block under another finding's anchor, which last-wins parsing then
 * adopts. Every field rendered outside a table cell belongs here.
 *
 * A round's relayed size is this ceiling times the number of findings. Findings
 * are never dropped or merged to fit a budget: the ceiling bounds each
 * finding's prose, never the set of defects reported.
 */
export const RELAYED_FIELD_MAX_CHARS = {
  id: 100,
  location: 300,
  summary: 500,
  repro: 600,
  lens: 100,
} as const;

type RelayedField = keyof typeof RELAYED_FIELD_MAX_CHARS;

/**
 * A relayed string: non-empty, single-line, and refused past its ceiling with
 * the actual length named.
 *
 * Single-line is not cosmetic. A relayed field is rendered either as one table
 * cell — and the cell writer collapses line breaks, so a multi-line value would
 * come back different than it went in — or as a raw line in an artifact and in
 * the round digest, where a line break forges structure: an extra digest line
 * carrying a `repro:` the loop would run, or a second evidence block under
 * another finding's anchor. Refusing it is what makes both surfaces honest.
 */
function relayedString(field: RelayedField, label: string = field) {
  const ceiling = RELAYED_FIELD_MAX_CHARS[field];
  return z
    .string()
    .min(1)
    .max(ceiling, {
      error: (issue) =>
        `${label} is ${String(issue.input).length} characters; the relayed-field ceiling is ${ceiling} — move the prose into \`evidence\`, which has no ceiling`,
    })
    .refine((v) => !/[\r\n]/.test(v), {
      error: `${label} must be a single line — it is rendered as one table cell or one raw line; put anything longer in \`evidence\``,
    });
}

/**
 * One review finding as the reviewer reports it. `id` is the finding's stable
 * identity across rounds — code edits shift line numbers, so whether a finding
 * is "the same one as last round" is the reviewer's call, never inferred from
 * the location string: an id no row carries opens a new row, unless the row it
 * would land on carries no id either (the pre-ids shape, which that id adopts).
 * A finding without an `id` is keyed by (location, lens) against the rows that
 * predate the round, minus any the round names by id.
 *
 * `repro` and `evidence` split what used to be one blob: the command a reader
 * runs to see the defect travels back with the finding, the prose that argued
 * for it lands in `review.md`. Hence the two cross-field rules below — a
 * critical without a `repro` leaves the orchestrator nothing to verify with,
 * and evidence without an `id` has no anchor to be written under.
 */
export const ReviewFindingSchema = z
  .object({
    /** Stable identity across rounds; reuse the prior round's id to update a row.
     *  Relayed AND rendered as a raw line (it anchors the evidence block), so it
     *  carries the same single-line ceiling as every other relayed field. */
    id: relayedString('id').optional(),
    /** file:line (or file section) the finding anchors to — display, not identity. */
    location: relayedString('location'),
    severity: z.enum(REVIEW_SEVERITIES),
    /** Review lens that surfaced it (e.g. correctness, security, test-quality).
     *  Printed into the round digest, so relayed and bounded like the rest. */
    lens: relayedString('lens'),
    /** Bookkeeping state the reviewer assigns (open / fixed / wontfix / …). */
    status: z.string().min(1).default('open'),
    /** One-line description shown in the review.md table. */
    summary: relayedString('summary'),
    /** A re-runnable command that shows the defect — a failing-test invocation,
     *  or a read/grep probe that displays the cited code. Re-run after the fix,
     *  it is also what shows the fix worked. */
    repro: relayedString('repro').optional(),
    /** Full evidence prose, written to review.md's evidence section by the
     *  merge. Uncapped — it never enters a return payload. */
    evidence: z.string().min(1).optional(),
  })
  .check((ctx) => {
    const f = ctx.value;
    if (f.severity === 'critical' && f.repro === undefined) {
      ctx.issues.push({
        code: 'custom',
        input: f,
        path: ['repro'],
        message:
          'a critical finding must carry `repro` — the orchestrating context confirms the defect exists by running that command, not by reading relayed prose',
      });
    }
    if (f.id === undefined && (f.repro !== undefined || f.evidence !== undefined)) {
      ctx.issues.push({
        code: 'custom',
        input: f,
        path: ['id'],
        message:
          'a finding carrying `repro` or `evidence` must carry `id` — the artifact anchors its evidence block by that id, so evidence without one has nowhere to land',
      });
    }
  });
export type ReviewFinding = z.infer<typeof ReviewFindingSchema>;

/** The `--findings` payload: one review round's findings. */
export const ReviewFindingsInputSchema = z.array(ReviewFindingSchema);

const focusText = z.string().trim().min(1);
const focusPath = z.string().refine(p => p.trim() === p && isNormalizedProjectPath(p) &&
  !p.split('/').includes('.git') && !/[\r\n]/.test(p));

export const ReviewFocusSchema = z.strictObject({
  changes: z.array(z.strictObject({ path: focusPath, functions: z.array(focusText).min(1) })).min(1),
  companions: z.array(z.strictObject({
    path: focusPath, kind: z.enum(['stamp', 'count']), evidence: focusText,
  })).default([]),
  bounded: z.literal(true),
  contract_changed: z.literal(false),
  predicate: focusText,
  ripple: focusText,
}).refine(({ changes, companions }) => {
  const paths = [...changes, ...companions].map(file => file.path);
  return new Set(paths).size === paths.length;
}, 'Each review path must appear exactly once');
export type ReviewFocus = z.infer<typeof ReviewFocusSchema>;

// --- test gate (`change status implemented`, `review merge`) ---

/**
 * The fresh-test gate both lifecycle entrances share (REQ-LIB-080). The facts are
 * collected from the target change's metadata and the current snapshot; the
 * decision is a pure function of them; the assessment adds a live recheck so no
 * write lands on a stale verdict. No test is ever executed here — evidence comes
 * only from `prospec check --record-tests`.
 */

/** `quality_log.skill` label for an exemption WARN. A producer label, not a
 *  skill: `prospec-review` would be counted as a completed review round. */
export const TEST_GATE_PRODUCER = 'prospec-test-gate';

/** `quality_log.skill` label for a delegation that ended without an admissible
 *  payload. A producer label, for the same reason as `TEST_GATE_PRODUCER`: a
 *  station label would close a review round or read as a verifier result. */
export const DELEGATION_PRODUCER = 'prospec-delegation';

/** The WARN every exemption carries, followed by the entrance and reason. */
export const TEST_GATE_NOT_ADJUDICATED = 'tests: not-adjudicated';
export const TEST_GATE_ENTRANCES = ['implemented', 'review merge'] as const;
export type TestGateEntrance = (typeof TEST_GATE_ENTRANCES)[number];

/** The one remediation every refusal prints — target-scoped, so a sibling change
 *  is never the one re-recorded. */
export function testGateRemediation(changeName: string): string {
  return `prospec check --record-tests --change ${changeName}`;
}

/** The scoped remediation review merge adds when `test_evidence.scoped_command`
 *  is configured (REQ-LIB-118) — the full one above stays listed beside it. */
export function scopedTestGateRemediation(changeName: string): string {
  return `prospec check --record-tests --scoped --change ${changeName}`;
}

/** Which evidence tiers an entrance accepts (REQ-LIB-118). Only review merge
 *  widens it; every other caller keeps the full-only default. */
export interface TestEvidencePolicy {
  acceptedTiers: readonly TestTier[];
}
export const DEFAULT_TEST_EVIDENCE_POLICY: TestEvidencePolicy = { acceptedTiers: ['full'] };
export const REVIEW_MERGE_TEST_EVIDENCE_POLICY: TestEvidencePolicy = { acceptedTiers: ['full', 'scoped'] };

export const TEST_EVIDENCE_VERDICTS = ['pass', 'exempt', 'refuse'] as const;
export type TestEvidenceVerdict = (typeof TEST_EVIDENCE_VERDICTS)[number];
export { TEST_EVIDENCE_EXEMPTIONS, type TestEvidenceExemption } from './evidence-scope.js';

/** The latest `test_attempt` as the gate reads it. */
export interface TestEvidenceAttempt {
  identity?: TestEvidenceIdentity;
  date?: string;
  id: string;
  outcome: string;
  /** Present only for a non-full attempt (REQ-TYPES-120). */
  tier?: Exclude<RecordedTestTier, 'full'>;
  command?: string;
  exitCode?: number;
  signal?: string;
  reason?: string;
  beforeDigest?: string;
  afterDigest?: string;
}

/** Target-scoped facts the policy judges — one change, never its siblings. */
export interface TestEvidenceFacts {
  changeName: string;
  scale: string;
  /** `backfill-draft.md` beside the metadata proves the backfill exemption. */
  backfillDraftPresent: boolean;
  /** Why the test command cannot run here, or null when it resolves. */
  commandUnavailableReason: string | null;
  /** The current effective test-input digest; null when unprovable / not Git. */
  currentDigest: string | null;
  currentIdentity?: TestEvidenceIdentity;
  currentCommand?: string | null;
  snapshotReason?: string;
  /** The current config opts into full-run reuse (REQ-TYPES-121); absent otherwise. */
  fullRunReuse?: true;
  /** Durable `test_provenance` — the last certified run, pass or fail. */
  recordedDigest: string | null;
  recordedExitCode: number | null;
  recordedCommand: string;
  recordedAttemptId?: string;
  recordedIdentity?: TestEvidenceIdentity;
  recordedDate?: string;
  versionSupported: boolean;
  /** The durable record's tier — present only when it is not `full`. */
  recordedTier?: Exclude<RecordedTestTier, 'full'>;
  latestAttempt?: TestEvidenceAttempt;
}

export type TestEvidenceDecision =
  | { verdict: 'pass'; attemptId: string; reuse?: TestEvidenceReuse }
  | {
      verdict: 'exempt';
      exemption: TestEvidenceExemption;
      reason: string;
      /** Same marker as on a refusal below — carried on an exemption too, because
       *  the drift evaluator's historical per-subject skip for an unspawnable
       *  attempt must outrank the proven-backfill relaxation, not be swallowed by it. */
      attemptUnavailable?: boolean;
    }
  | {
      verdict: 'refuse';
      reason: string;
      /** A recorded actual non-zero exit — refused before any exemption. */
      knownFailure: boolean;
      evidenceStale?: true;
      /** The latest attempt's id when it is a failed attempt with an actual
       *  non-zero exit — the only refusal `review merge` counts. */
      failedAttemptId?: string;
      /** The latest attempt could not spawn the command against OLDER inputs
       *  while the command resolves now — a gate refuses (re-run is due), while
       *  the drift evaluator keeps its historical per-subject skip. */
      attemptUnavailable?: boolean;
    };

/** How a gate admitted an entrance — the result both services report and the
 *  formatters render (a refusal is the thrown `TestGateError`, never a result). */
export interface TestGateOutcome {
  reuse?: TestEvidenceReuse;
  /** Set only when the gate certified scoped evidence (review merge). */
  tier?: 'scoped';
  verdict: 'pass' | 'exempt';
  /** Set on an exemption: which explicit policy admitted it, and why. */
  exemption?: TestEvidenceExemption;
  reason?: string;
  /** Whether this call appended the `tests: not-adjudicated` WARN (false on a
   *  deduplicated replay of the same entrance and reason). */
  warningRecorded: boolean;
}

/** A live, target-scoped assessment: the facts, the verdict over them, and a
 *  recheck that re-reads the observed inputs (metadata bytes, draft, config,
 *  snapshot) so a gate never writes on a verdict its inputs have outrun. */
export interface CurrentTestEvidenceAssessment {
  scopedReview?: TestInputState;
  facts: TestEvidenceFacts;
  decision: TestEvidenceDecision;
  recheck(): boolean;
}

// --- verify record (`prospec verify record`) ---

/**
 * Verify's 5+1 dimension registry — canonical name + who adjudicates it.
 * Machine dimensions are sourced by the CLI from the drift report and
 * test_provenance; judgment dimensions arrive as reviewer input. 3/5 is mixed —
 * the rule inventory is machine-supplied but the graded half is the violation
 * judgment, so it is registered as `judgment` (matching the skill contract).
 */
export const VERIFY_DIMENSIONS = [
  { name: 'task-completion', adjudicator: 'machine' },
  { name: 'delta-spec-compliance', adjudicator: 'judgment' },
  { name: 'constitution', adjudicator: 'judgment' },
  { name: 'knowledge', adjudicator: 'machine' },
  { name: 'tests', adjudicator: 'machine' },
  { name: 'design', adjudicator: 'judgment' },
] as const satisfies ReadonlyArray<{
  name: string;
  adjudicator: (typeof DIMENSION_ADJUDICATORS)[number];
}>;

export type VerifyDimensionName = (typeof VERIFY_DIMENSIONS)[number]['name'];

export const JUDGMENT_DIMENSION_NAMES = VERIFY_DIMENSIONS.filter(
  (d) => d.adjudicator === 'judgment',
).map((d) => d.name);

export const MACHINE_DIMENSION_NAMES = VERIFY_DIMENSIONS.filter(
  (d) => d.adjudicator === 'machine',
).map((d) => d.name);

export const ConstitutionRuleJudgmentSchema = z.object({
  name: z.string().min(1),
  result: z.enum(DIMENSION_RESULTS),
  statement: z.string().optional(),
  applicability: z.literal('pre-existing-code').optional(),
}).superRefine((rule, ctx) => {
  if (rule.applicability === undefined) return;
  if (rule.result !== 'FAIL' && rule.result !== 'WARN') {
    ctx.addIssue({ code: 'custom', path: ['result'], message: 'pre-existing-code requires an adjudicated FAIL or WARN' });
  }
  if (!rule.statement?.trim()) {
    ctx.addIssue({ code: 'custom', path: ['statement'], message: 'pre-existing-code requires a non-empty debt and artifact-compliance statement' });
  }
});
export type ConstitutionRuleJudgment = z.infer<typeof ConstitutionRuleJudgmentSchema>;

/**
 * Per-requirement judgment and context contracts (REQ-TYPES-104).
 */
export const EVIDENCE_KINDS = ['executable', 'document', 'architecture'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const JudgmentItemSchema = z
  .object({
    req_id: relayedString('id', 'req_id'),
    result: z.enum(DIMENSION_RESULTS),
    evidence_kind: z.enum(EVIDENCE_KINDS),
    evidence: z.string().optional(),
    repro: relayedString('repro', 'repro').optional(),
  })
  .superRefine((val, ctx) => {
    if (val.result === 'PASS' || val.result === 'WARN' || val.result === 'FAIL') {
      if (val.evidence === undefined || val.evidence.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `result "${val.result}" requires non-empty evidence`,
          path: ['evidence'],
        });
      }
    } else if (val.result === 'not-applicable') {
      if (val.evidence === undefined || val.evidence.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'not-applicable requires evidence justification',
          path: ['evidence'],
        });
      }
    }

    if (val.evidence_kind === 'executable' && (val.result === 'PASS' || val.result === 'FAIL')) {
      if (val.repro === undefined || val.repro.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `executable ${val.result} requires non-empty repro command`,
          path: ['repro'],
        });
      }
    }
  });
export type JudgmentItem = z.infer<typeof JudgmentItemSchema>;

export const ScenarioFindingSchema = z.object({
  scenario_id: relayedString('id', 'scenario_id'),
  affected_req_ids: z.array(relayedString('id', 'affected_req_ids[]')).default([]),
  spec_location: relayedString('location', 'spec_location'),
  result: z.enum(['WARN', 'FAIL']),
  summary: relayedString('summary', 'summary'),
  evidence: z
    .string()
    .min(1)
    .refine((v) => v.trim().length > 0, 'evidence must not be whitespace only'),
});
export type ScenarioFinding = z.infer<typeof ScenarioFindingSchema>;

/**
 * One judgment dimension's verdict as the grader reports it — the richer of the
 * two input forms `verify record` accepts (the other is the repeatable
 * `--dimension name=result` flag, which carries the verdict alone).
 *
 * Deliberately built on the SAME ceilings as a review finding: both stations
 * delegate to a fresh context and both get the prose back, so a second set of
 * numbers here would be a second payload contract to keep in step.
 */
export const JudgmentDimensionInputSchema = z
  .object({
    /** Rendered as the block anchor AND its heading — a raw line, so bounded.
     *  Shares the `id` ceiling (it plays the same structural role) but is refused
     *  under its OWN name: a message reading "id is 101 characters" would send the
     *  caller looking for a field its payload does not have. */
    name: relayedString('id', 'name'),
    result: z.enum(DIMENSION_RESULTS),
    /** The grading context, REQUIRED for a judgment verdict: `fresh-subagent` or
     *  `in-session`. Self-declared — the CLI cannot detect it — and load-bearing:
     *  `in-session` caps the grade below S. Required here (not `.optional()`) so a
     *  file-form entry omitting it is refused at the schema layer, matching the
     *  flag form's service-layer refusal. */
    graded_by: z.enum(DIMENSION_GRADED_BY),
    /** Free-string self-report of the grading executor (model / harness). Optional
     *  and non-blocking — recorded for future per-executor statistics (no station
     *  consumes it yet), not a gate. */
    executor: z.string().min(1).optional(),
    /** One-line verdict rationale — relayed, so bounded. */
    summary: relayedString('summary').optional(),
    /** The command that re-establishes this verdict. */
    repro: relayedString('repro').optional(),
    /** Full grading evidence, written to verify.md. Uncapped — never relayed. */
    evidence: z.string().min(1).optional(),
    /** Per-rule constitution verdicts, meaningful only for the constitution dimension (additive). */
    constitution_rules: z.array(ConstitutionRuleJudgmentSchema).optional(),
    /** Optional per-REQ items, context_id and scenario_findings (delta-spec-compliance only). */
    items: z.array(JudgmentItemSchema).optional(),
    context_id: relayedString('id', 'context_id').optional(),
    scenario_findings: z.array(ScenarioFindingSchema).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.name !== 'constitution' && val.constitution_rules !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'constitution_rules is only permitted on the constitution dimension',
        path: ['constitution_rules'],
      });
    }
    if (val.name !== 'delta-spec-compliance') {
      if (val.items !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'items is only permitted on the delta-spec-compliance dimension',
          path: ['items'],
        });
      }
      if (val.context_id !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'context_id is only permitted on the delta-spec-compliance dimension',
          path: ['context_id'],
        });
      }
      if (val.scenario_findings !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'scenario_findings is only permitted on the delta-spec-compliance dimension',
          path: ['scenario_findings'],
        });
      }
    }
  });
export type JudgmentDimensionInput = z.infer<typeof JudgmentDimensionInputSchema>;

/** The `--dimensions` payload: one verify run's judgment verdicts. */
export const JudgmentDimensionsInputSchema = z.array(JudgmentDimensionInputSchema);

/**
 * Closed VerificationContext contract (REQ-TYPES-104, REQ-SERVICES-115).
 */
export const VerificationContextSpecSchema = z.strictObject({
  source: z.string().min(1),
  content: z.string(),
  digest: z.string().min(1),
  req_ids: z.array(z.string().min(1)),
});

export const VerificationContextProposalSchema = z.strictObject({
  source: z.string().min(1),
  digest: z.string().min(1),
});

export const VerificationContextBaselineSchema = z.strictObject({
  status: z.enum(['frozen', 'pending', 'unavailable']),
  revision: z.number().int().positive().optional(),
  digest: z.string().optional(),
  scenarios: z.array(AcceptanceScenarioSchema).optional(),
  proposal_mismatch: z.boolean().optional(),
});

export const VerificationContextTestAttemptSchema = z.strictObject({
  status: z.string().min(1),
  attempt_id: z.string().optional(),
  exit_code: z.number().int().nullable().optional(),
  command: z.string().optional(),
  summary: z.string().optional(),
});

export const VerificationContextSnapshotSchema = z.strictObject({
  digest: z.string().min(1),
  scope: z.string().optional(),
});

export const VerificationContextSchema = z.strictObject({
  evidence_scope: EvidenceScopeSchema.optional(),
  version: z.literal(1),
  change_name: z.string().min(1),
  scale: z.enum(CHANGE_SCALES),
  spec: VerificationContextSpecSchema,
  proposal: VerificationContextProposalSchema,
  baseline: VerificationContextBaselineSchema,
  test_attempt: VerificationContextTestAttemptSchema,
  snapshot: VerificationContextSnapshotSchema,
  context_id: z.string().min(1),
});

export type VerificationContextSpec = z.infer<typeof VerificationContextSpecSchema>;
export type VerificationContextProposal = z.infer<typeof VerificationContextProposalSchema>;
export type VerificationContextBaseline = z.infer<typeof VerificationContextBaselineSchema>;
export type VerificationContextTestAttempt = z.infer<typeof VerificationContextTestAttemptSchema>;
export type VerificationContextSnapshot = z.infer<typeof VerificationContextSnapshotSchema>;
export type VerificationContext = z.infer<typeof VerificationContextSchema>;

export interface CurrentVerificationContextAssessment {
  context: VerificationContext;
  recheck(): boolean;
}

// --- planning verifiers (`prospec change log --verifier-report`) ---

/**
 * The plan / tasks verifier verdict vocabulary (owned by `change.ts`, where the
 * quality_log entry carries it as the sink's stamp). `FLAWS` is the rubric's word
 * for a structural defect and maps to the gate three-state `FAIL` when recorded;
 * the rubric references render THIS list (injected by `agent sync`), so the enum
 * cannot drift into a `FLAW`/`FLAWS` split again.
 */
export { PLANNING_VERDICTS };
export type PlanningVerdict = (typeof PLANNING_VERDICTS)[number];

/** The Architecture Verifier's five orthogonal dimensions (plan station). */
export const PLAN_VERIFIER_DIMENSIONS = [
  'project_layering',
  'blast_radius',
  'state_safety',
  'delta_spec',
  'reuse',
] as const;

/** The Task Verifier's four orthogonal dimensions (tasks station). */
export const TASKS_VERIFIER_DIMENSIONS = [
  'bidirectional_coverage',
  'dag_topological_order',
  'tdd_module_closure',
  'task_sizing_schema',
] as const;

/**
 * One verifier report, closed at every level. `rationale` and each `warnings[]`
 * item are appended to `quality_log.warnings` and printed by `prospec status` as
 * raw lines, so they carry the relayed `summary` ceiling (single line, bounded);
 * `evidence` is the uncapped home for detail. No lenient normalization: `flaws`
 * or ` FLAWS ` is refused, never coerced.
 */
function verifierReportSchema<const D extends readonly [string, ...string[]]>(dimensions: D) {
  const dimension = z.strictObject({
    result: z.enum(PLANNING_VERDICTS),
    rationale: relayedString('summary', 'rationale'),
  });
  return z.strictObject({
    verdict: z.enum(PLANNING_VERDICTS),
    dimensions: z.strictObject(
      Object.fromEntries(dimensions.map((name) => [name, dimension])) as Record<
        D[number],
        typeof dimension
      >,
    ),
    evidence: z.string().min(1),
    mandatory: z.array(nonBlank).optional(),
    warnings: z.array(relayedString('summary', 'warnings[]')).optional(),
  });
}

const nonBlank = z.string().regex(/\S/);
const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);

function validCorrections(report: {
  verdict: PlanningVerdict;
  mandatory?: string[];
  direction?: { mandatory: string[] };
}): boolean {
  if (report.direction && report.mandatory) return false;
  const items = report.direction?.mandatory ?? report.mandatory ?? [];
  return new Set(items).size === items.length && (report.verdict !== 'PASS' || items.length === 0);
}
const correctionError = {
  path: ['mandatory'], message: 'Use one list of distinct corrections, empty for PASS',
};

export const PlanVerifierReportSchema = verifierReportSchema(PLAN_VERIFIER_DIMENSIONS).extend({
  direction: DirectionEvidenceSchema.optional(),
}).refine(validCorrections, correctionError);
export const TasksVerifierReportSchema = verifierReportSchema(TASKS_VERIFIER_DIMENSIONS)
  .refine(validCorrections, correctionError);

const confirmationSchema = z.strictObject({
  kind: z.literal('confirmation'),
  base_attempt_id: nonBlank,
  fixes: z.array(z.strictObject({ item: nonBlank, fixed: z.boolean() })).min(1),
  diff_check: nonBlank,
  evidence: nonBlank,
  verdict: z.enum(PLANNING_VERDICTS),
  mandatory: z.array(nonBlank).optional(),
  warnings: z.array(relayedString('summary', 'warnings[]')).optional(),
}).refine(validCorrections, correctionError)
  .refine((report) => report.verdict === 'FLAWS' || report.fixes.every((fix) => fix.fixed), {
    path: ['verdict'], message: 'An unresolved fix requires FLAWS',
  });
const PlanConfirmationSchema = confirmationSchema.safeExtend({
  direction: DirectionEvidenceSchema.optional(),
  plan_sha256: sha256Hex,
  delta_sha256: sha256Hex,
  spec_check: nonBlank,
});
const TasksConfirmationSchema = confirmationSchema.safeExtend({ tasks_sha256: sha256Hex });
export type PlanConfirmation = z.infer<typeof PlanConfirmationSchema>;
export type TasksConfirmation = z.infer<typeof TasksConfirmationSchema>;
export type PlanVerifierReport = z.infer<typeof PlanVerifierReportSchema>;
export type TasksVerifierReport = z.infer<typeof TasksVerifierReportSchema>;

/**
 * Which report schema a station skill's verifier writes — keyed by the skill name
 * `prospec change log --skill` receives. A skill absent here has no verifier
 * report contract, and `--verifier-report` is refused for it.
 */
export const VERIFIER_REPORT_SCHEMAS = {
  'prospec-plan': z.discriminatedUnion('kind', [
    PlanVerifierReportSchema.safeExtend({ kind: z.undefined().optional() }),
    PlanConfirmationSchema,
  ]),
  'prospec-tasks': z.discriminatedUnion('kind', [
    TasksVerifierReportSchema.safeExtend({ kind: z.undefined().optional() }),
    TasksConfirmationSchema,
  ]),
} as const;
export type VerifierReportSkill = keyof typeof VERIFIER_REPORT_SCHEMAS;

export function isVerifierReportSkill(skill: string): skill is VerifierReportSkill {
  return Object.hasOwn(VERIFIER_REPORT_SCHEMAS, skill);
}

/** The gate three-state a planning verdict records as. */
export function planningVerdictToGateResult(verdict: PlanningVerdict): GateResult {
  return verdict === 'FLAWS' ? 'FAIL' : verdict;
}

// --- learn upsert (`prospec learn upsert`) ---

/** Promotion-routing labels the ledger tracks (promotion-format reference). */
export const LESSON_KINDS = ['convention', 'playbook', 'constitution'] as const;
export type LessonKind = (typeof LESSON_KINDS)[number];

/**
 * One lesson upsert. `key` is the deterministic ledger key the skill assigns —
 * semantic matching ("is this the same lesson?") is the LLM step; given the
 * key, the upsert (frequency increment, source_changes union, scoring) is
 * mechanical.
 */
export const LessonInputSchema = z.object({
  key: z.string().min(1),
  description: z.string().min(1),
  kind: z.enum(LESSON_KINDS),
  /** The change (or session) this occurrence came from; unioned, never duplicated. */
  source_change: z.string().min(1),
  /** Module names looked up from module-map; unioned across occurrences. */
  impact_modules: z.array(z.string().min(1)).default([]),
});
export type LessonInput = z.infer<typeof LessonInputSchema>;

// --- validate (`prospec validate <kind>`) ---

/**
 * Artifact kinds `prospec validate` grades. `slug`, `promote-scaffold`,
 * `module-readme` and `candidates` are complete machine verdicts; `backfill-draft` reports the
 * structural subset only (sections, headers, NEEDS-CLARIFICATION count and
 * locations) — ratio-exemption classification is semantic judgment and stays in
 * the skill.
 */
export const VALIDATE_KINDS = [
  'proposal',
  'slug',
  'backfill-draft',
  'promote-scaffold',
  'module-readme',
  'candidates',
] as const;
export type ValidateKind = (typeof VALIDATE_KINDS)[number];

// --- plan candidate selection (`prospec validate candidates`, `change log --signoff`) ---

/** Who selected the plan decision. Distinct from the judgment-dimension `graded_by`
 *  (fresh-subagent | in-session): here the question is human vs the orchestrating session. */
export const DECISION_GRADED_BY = ['human', 'in-session'] as const;
export type DecisionGradedBy = (typeof DECISION_GRADED_BY)[number];

export const DECISION_DIMENSIONS = [
  'blast_radius_complexity',
  'constitution_layering',
  'extensibility_simplicity',
] as const;

/** One candidate architecture (`candidates/option-*.json`), written by a generator. */
export const CandidatePayloadSchema = z.strictObject({
  id: z.enum(CANDIDATE_IDS),
  title: z.string().min(1),
  overview: z.string().min(1),
  trade_offs: z.strictObject({
    pros: z.array(z.string()),
    cons: z.array(z.string()),
    blast_radius: z.string(),
  }),
  call_chain: z.array(z.string()).optional(),
  estimated_lines: z.number().nonnegative().optional(),
  touched_modules: z.array(z.string()).optional(),
});
export type CandidatePayload = z.infer<typeof CandidatePayloadSchema>;

/** The selection record (`candidates/decision.json`). */
export const DecisionPayloadSchema = z.strictObject({
  recommended_option: z.enum(PLAN_DECISION_OPTIONS),
  evaluation_matrix: z
    .array(
      z.strictObject({
        dimension: z.enum(DECISION_DIMENSIONS),
        winner: z.enum([...CANDIDATE_IDS, 'tie']),
        score_rationale: z.string().min(1),
      }),
    )
    .length(DECISION_DIMENSIONS.length)
    .refine((items) => new Set(items.map((i) => i.dimension)).size === items.length, {
      message: 'each evaluation dimension must appear exactly once',
    }),
  rationale: z.string().min(1),
  hybrid_recommendation: z.string().optional(),
  graded_by: z.enum(DECISION_GRADED_BY),
});
export type DecisionPayload = z.infer<typeof DecisionPayloadSchema>;

// --- learn lens yield (`prospec learn yield`) ---

export const LENS_RETIREMENT_ACTIONS = ['retire', 'review', 'keep'] as const;
export type LensRetirementAction = (typeof LENS_RETIREMENT_ACTIONS)[number];

export const LensYieldThresholdsSchema = z.object({
  consecutive_zero_threshold: z.number().int().positive().default(5),
  min_invocations: z.number().int().positive().default(3),
  min_yield: z.number().min(0).max(1).default(0.1),
});
export type LensYieldThresholds = z.infer<typeof LensYieldThresholdsSchema>;

export const LensYieldStatSchema = z.object({
  lens: z.string().min(1),
  invocations: z.number().int().nonnegative(),
  /** Runs recorded via `--lenses`; the retirement evidence bar counts only these. */
  declared_invocations: z.number().int().nonnegative().optional(),
  confirmed_findings: z.number().int().nonnegative(),
  yield_ratio: z.number().min(0).max(1),
  confirmed_per_invocation: z.number().nonnegative().optional(),
  consecutive_zero_changes: z.number().int().nonnegative(),
  last_yield_change: z.string().optional(),
  action: z.enum(LENS_RETIREMENT_ACTIONS),
  reason: z.string().optional(),
  invocation_source: z.enum(['declared', 'rows']).default('declared'),
});
export type LensYieldStat = z.infer<typeof LensYieldStatSchema>;

export const LensYieldReportSchema = z.object({
  generated_at: z.string(),
  total_changes_analyzed: z.number().int().nonnegative(),
  thresholds: LensYieldThresholdsSchema,
  stats: z.array(LensYieldStatSchema),
});
export type LensYieldReport = z.infer<typeof LensYieldReportSchema>;
