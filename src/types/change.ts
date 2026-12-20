import { createHash } from 'node:crypto';
import { z } from 'zod';
import { RetryLinkSchema, ABANDON_MANIFEST } from './abandon.js';
import { isNormalizedProjectPath, ReviewLimitSchema } from './config.js';

function readMetadataObject<T extends z.ZodType>(schema: T) {
  return z.preprocess((value, ctx) => {
    if (value !== null && typeof value === 'object' && Object.hasOwn(value, '__proto__')) {
      ctx.addIssue({ code: 'custom', path: ['__proto__'], message: 'Reserved metadata property "__proto__" cannot be preserved by object projection' });
      return z.NEVER;
    }
    return value;
  }, schema);
}

/**
 * ChangeMetadata schema — validates metadata.yaml in change directories
 *
 * State transitions: story → plan → tasks → implemented → verified → archived
 * (canonical source: prospec/ai-knowledge/_status-lifecycle.md)
 */

export const CHANGE_STATUSES = ['story', 'plan', 'tasks', 'implemented', 'verified', 'archived', 'abandoned'] as const;

/** Process weight per change (BL-004). Absent on existing metadata means `standard`.
 *  `backfill` is a promotion-time scale set only by `prospec-promote-backfill` (documents
 *  existing brownfield code); verify/archive branch on it like `quick`. */
export const CHANGE_SCALES = ['quick', 'standard', 'full', 'backfill'] as const;

/** Severity vocabulary shared with Entry/Exit gates and verify (no fourth state). */
export const GATE_RESULTS = ['PASS', 'WARN', 'FAIL'] as const;

/** prospec-verify quality grade vocabulary (S/A graduate; B/C/D do not). */
export const VERIFY_GRADES = ['S', 'A', 'B', 'C', 'D'] as const;

/** The plan / tasks verifier verdict vocabulary — `FLAWS` records as gate `FAIL`.
 *  Lives here (not in station.ts) because a quality_log entry carries it as the
 *  sink's provenance stamp; station.ts re-exports it for the report schemas. */
export const PLANNING_VERDICTS = ['PASS', 'WARN', 'FLAWS'] as const;

/** Candidate ids a full-scale plan may select, plus a synthesized `hybrid`. Lives
 *  here because a quality_log sign-off entry carries one as its provenance stamp. */
export const CANDIDATE_IDS = ['option-a', 'option-b', 'option-c'] as const;
export const PLAN_DECISION_OPTIONS = [...CANDIDATE_IDS, 'hybrid'] as const;
export type PlanDecisionOption = (typeof PLAN_DECISION_OPTIONS)[number];
/** What a plan sign-off may name: a candidate decision (full scale) or `plan` — the
 *  reviewed plan version itself, for a scale that selects no candidate. */
export const PLAN_SIGNOFF_OPTIONS = [...PLAN_DECISION_OPTIONS, 'plan'] as const;
export type PlanSignoffOption = (typeof PLAN_SIGNOFF_OPTIONS)[number];

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const nonBlank = z.string().regex(/\S/);
const PlanDirectionRequestSchema = z.strictObject({
  kind: z.literal('request'),
  request_id: digest,
  scope: nonBlank.regex(/^[^\r\n]+$/),
  new_decision: z.boolean(),
  scale: z.enum(['standard', 'full']),
  acceptance_digest: digest,
  comparison_digest: digest,
  recommended_option: z.enum(PLAN_SIGNOFF_OPTIONS),
});
const PlanDirectionSchema = z.discriminatedUnion('kind', [
  PlanDirectionRequestSchema,
  z.strictObject({
    kind: z.literal('answer'),
    request_id: digest,
    selected_option: z.enum(PLAN_SIGNOFF_OPTIONS),
    note: nonBlank,
  }),
]);
export type PlanDirectionRequest = z.infer<typeof PlanDirectionRequestSchema>;
export type PlanDirection = z.infer<typeof PlanDirectionSchema>;

export const DirectionEvidenceSchema = z.strictObject({
  request_id: nonBlank,
  selected_option: z.enum(PLAN_SIGNOFF_OPTIONS),
  plan_sha256: digest,
  delta_sha256: digest,
  mandatory: z.array(nonBlank),
});

export interface VerifierConfirmation {
  attemptId: string;
  mandatory: string[];
  count: number;
  limit: number;
  halted: boolean;
}

const VerifierResolutionSchema = z.strictObject({ attempt_id: nonBlank, reason: nonBlank });

export interface DirectionAssessment {
  state: 'unneeded' | 'choice' | 'verify' | 'complete';
  request?: PlanDirectionRequest;
  selection?: PlanSignoffOption;
  stale?: boolean;
  invalidComparison?: boolean;
  mandatory?: string[];
}


/** Retry escalations only: sign-off and knowledge-input halts have other owners. */
export const ESCALATION_TRIGGERS = [
  'oscillation', 'max_rounds_exceeded', 'unrecoverable_critical',
  'persistent_test_failure', 'fix_induced_threshold_exceeded', 'station_retry_limit_exceeded',
] as const;
export const ESCALATION_STATIONS = [
  'prospec-plan', 'prospec-tasks', 'prospec-review', 'prospec-verify',
] as const;
export type EscalationTrigger = (typeof ESCALATION_TRIGGERS)[number];
export type EscalationStation = (typeof ESCALATION_STATIONS)[number];

const EscalationAnchorShape = {
  event_id: z.string().min(1),
  station: z.enum(ESCALATION_STATIONS),
};
/** Append-only transitions, separate from verdicts, counts and round closes. */
const EscalationVariants = {
  trigger: z.object({
    ...EscalationAnchorShape, kind: z.literal('trigger'), trigger: z.enum(ESCALATION_TRIGGERS),
    legacy: z.boolean().optional(),
    /** Position of a legacy source preserved before its counts row is replaced. */
    source_index: z.number().int().nonnegative().optional(),
  }),
  resolve: z.object({ ...EscalationAnchorShape, kind: z.literal('resolve') }),
  override: z.object({
    ...EscalationAnchorShape, kind: z.literal('override'), grant_id: z.string().min(1),
    reason: z.string().refine((value) => value.trim().length > 0, 'An override needs a nonempty reason'),
  }),
  consume: z.object({
    ...EscalationAnchorShape, kind: z.literal('consume'), grant_id: z.string().min(1),
    attempt_id: z.string().min(1),
  }),
};
export const NewEscalationRecordSchema = z.discriminatedUnion('kind', [
  EscalationVariants.trigger, EscalationVariants.resolve,
  EscalationVariants.override, EscalationVariants.consume,
]);
export const EscalationRecordSchema = readMetadataObject(z.discriminatedUnion('kind', [
  EscalationVariants.trigger.loose(), EscalationVariants.resolve.loose(),
  EscalationVariants.override.loose(), EscalationVariants.consume.loose(),
]));
export type EscalationRecord = z.infer<typeof NewEscalationRecordSchema>;

export interface EscalationEvent {
  event_id: string;
  station: EscalationStation;
  trigger: EscalationTrigger;
  ordinal: number;
  legacy: boolean;
  source_index?: number;
}
export interface EscalationGrant {
  event_id: string | null;
  station: EscalationStation;
  grant_id: string | null;
  reason: string;
  consumed_by: string | null;
  legacy?: boolean;
  expired?: boolean;
}
export interface EscalationHistory {
  events: EscalationEvent[];
  pending: EscalationEvent | null;
  grants: EscalationGrant[];
  completeness: 'complete' | 'legacy-partial';
}

/** Lightweight receipt: evidence itself remains in the station artifact. */
export const NewAcceptedAttemptSchema = z.object({
  request_id: z.string().min(1),
  artifact_digest: z.string().min(1).optional(),
  base_digest: z.string().min(1).optional(),
  review_input_digest: z.string().min(1).optional(),
});
export const AcceptedAttemptSchema = readMetadataObject(NewAcceptedAttemptSchema.loose());
export type AcceptedAttempt = z.infer<typeof NewAcceptedAttemptSchema>;

/** Each sink collects these causal inputs; the pure identity function performs no I/O. */
export interface AttemptSpecInputs {
  proposal: string | null;
  deltaSpec: string | null;
  acceptance: NewAcceptanceBaseline | null;
}
export interface PlanningAttemptInputs {
  station: 'prospec-plan' | 'prospec-tasks';
  /** Canonical serialization of the schema-validated report, never its path. */
  report: string;
  resolution?: z.infer<typeof VerifierResolutionSchema>;
  warnings: readonly string[];
  specs: AttemptSpecInputs;
  plan: string | null;
  tasks: string | null;
  candidates: string | null;
  maxStationRetries: number;
}
export interface ReviewAttemptInputs {
  station: 'prospec-review';
  round: number;
  baseRound: number;
  findings: string;
  specs: AttemptSpecInputs;
  breakerConfig: string;
  testEvidence: string;
  reviewInputDigest?: string;
  delegation: string;
  priorState: string;
}
export interface VerifyAttemptInputs {
  station: 'prospec-verify';
  dimensions: readonly QualityDimension[];
  warnings: readonly string[];
  specs: AttemptSpecInputs;
  tasks: string | null;
  assessment: string;
  testEvidence: string;
  codeSnapshot: string;
  contextId: string | null;
  evidence: string;
  maxStationRetries: number;
}
export type EscalationAttemptInputs = PlanningAttemptInputs | ReviewAttemptInputs | VerifyAttemptInputs;

/** A single verify dimension's outcome. Wider than `GATE_RESULTS`: a dimension
 *  that does not apply to this change's scale is reported `not-applicable`, which
 *  `prospec-verify` mandates over PASS (a quick change has no delta-spec to
 *  compare, a backfill change has no tasks.md — an unchecked dimension must not
 *  read as a passed one). `not-adjudicated` is the distinct case where a dimension
 *  DOES apply but its machine adjudicator was unavailable (the drift engine could
 *  not run): claiming PASS would fake a verdict, and `not-applicable` would claim
 *  the dimension was moot. The gate `result` stays the three-state. */
export const DIMENSION_RESULTS = [...GATE_RESULTS, 'not-applicable', 'not-adjudicated'] as const;
export type DimensionResult = (typeof DIMENSION_RESULTS)[number];

/** Who decided a verify dimension: the deterministic drift engine, or the agent.
 *  Recorded per dimension so a later reader of quality_log can tell a machine
 *  verdict from a judgment call instead of guessing. */
export const DIMENSION_ADJUDICATORS = ['machine', 'judgment'] as const;

/** The context a judgment dimension was graded in — a fresh subagent that does
 *  not share the implementation's context, or the same in-session context that
 *  produced the change. Self-declared: the CLI cannot detect it. `in-session`
 *  makes grade S mechanically unattainable (see `lib/verify-grade`), because a
 *  grader validating its own reasoning is not independent evidence. */
export const DIMENSION_GRADED_BY = ['fresh-subagent', 'in-session'] as const;

/** One prospec-verify dimension outcome, for machine-aggregatable quality trends. */
export const QualityDimensionSchema = readMetadataObject(z.looseObject({
  name: z.string(),
  result: z.enum(DIMENSION_RESULTS),
  /** Optional keeps every pre-existing entry valid. */
  adjudicator: z.enum(DIMENSION_ADJUDICATORS).optional(),
  /** The grading context of a judgment dimension. Optional at the schema level so
   *  every pre-existing entry and every machine dimension stays valid; the
   *  "required for a judgment dimension" rule is enforced by `verify record`, not
   *  here. `in-session` caps the grade below S. */
  graded_by: z.enum(DIMENSION_GRADED_BY).optional(),
  /** Free-string self-report of who graded it (model / harness description). Not
   *  validated — prospec detects no model; it is a data source for `prospec-learn`
   *  per-executor statistics, absent when the grader did not declare one. */
  executor: z.string().optional(),
  /** Lightweight verify identity fields (REQ-TYPES-103, REQ-TYPES-104). */
  context_id: z.string().optional(),
  baseline_revision: z.number().int().positive().optional(),
}));

const reviewScopeFields = {
  in_loop: z.number().int().positive(),
  limit: ReviewLimitSchema,
  prefix: ReviewLimitSchema,
  major_stop: z.boolean(),
};
export const ReviewScopeSchema = z.discriminatedUnion('mode', [
  z.strictObject({ ...reviewScopeFields, mode: z.literal('full') }),
  z.strictObject({
    ...reviewScopeFields,
    mode: z.literal('focused'), files: z.number().int().positive(),
    companions: z.number().int().nonnegative(), focus_digest: z.string().regex(/^[a-f0-9]{64}$/),
  }),
]);
export type ReviewScope = z.infer<typeof ReviewScopeSchema>;

export function describeReviewRound(scope: ReviewScope & { round: number }): string {
  const basis = scope.mode === 'focused' ? `local, files=${scope.files}, companions=${scope.companions}`
    : scope.in_loop <= scope.prefix ? 'required' : 'default';
  return `#${scope.round} ${scope.mode} (in_loop=${scope.in_loop}, ${basis})`;
}

/** Field shape shared by the strict (build) and loose (read) entry views below. */
const QualityLogEntryShape = {
  skill: z.string(),
  date: z.string(), // ISO 8601 date
  result: z.enum(GATE_RESULTS),
  // `.default([])` only ever ADDS this key (the metadata-format reference
  // requires it present, `[]` when empty) — it never drops caller data.
  warnings: z.array(z.string()).default([]),
  /** prospec-verify grade; `result` stays the gate three-state, never a grade. */
  grade: z.enum(VERIFY_GRADES).optional(),
  /** prospec-verify 5+1 dimension results. */
  dimensions: z.array(QualityDimensionSchema).optional(),
  /** prospec-review criticals surfaced this round. */
  criticals_found: z.number().int().nonnegative().optional(),
  /** prospec-review criticals auto-fixed this round. */
  criticals_fixed: z.number().int().nonnegative().optional(),
  /** Incoming majors include resolved rows and never count toward the verify grade. */
  majors: z.number().int().nonnegative().optional(),
  review_scope: ReviewScopeSchema.optional(),
  /** prospec-review round this counts entry records (idempotency key for upsert,
   *  and discriminator that tells a merge-written counts entry from a round-less close entry). */
  round: z.number().int().nonnegative().optional(),
  /** Written ONLY by `prospec change log --verifier-report`: the plan/tasks verifier's
   *  own verdict, the provenance stamp that tells `prospec status` this entry IS the
   *  station's verifier result. A station's Exit Gate / Knowledge Gate entry under the
   *  same skill carries none, so it is never read as one. `result` stays the gate
   *  three-state (`FLAWS` → `FAIL`). */
  verifier_verdict: z.enum(PLANNING_VERDICTS).optional(),
  /** The plan verifier audits the authorized candidate, which can differ from the
   *  recommendation in `candidates/decision.json`. Without direction evidence, it
   *  uses the recommendation if valid. A `plan` direction omits this field.
   *  A later candidate `--signoff` must match the audited option. */
  audited_option: z.enum(PLAN_DECISION_OPTIONS).optional(),
  /** Written ONLY by `prospec change log --verifier-report` for the plan station: the
   *  `planVersionDigest` of the plan.md and delta-spec.md the verifier audited. */
  audited_plan_digest: z.string().optional(),
  verifier_kind: z.enum(['full', 'confirmation']).optional(),
  mandatory: z.array(nonBlank).optional(),
  verifier_resolution: VerifierResolutionSchema.optional(),
  direction: DirectionEvidenceSchema.optional(),
  /** Written ONLY by `prospec change log --signoff`: the human's plan sign-off, the
   *  provenance stamp that unlocks a plan sign-off pause. It is not a gate result, so
   *  it neither counts as nor hides a verifier result or an unresolved WARN. */
  signoff_option: z.enum(PLAN_SIGNOFF_OPTIONS).optional(),
  /** Written ONLY by `prospec change log --signoff`: the plan version signed off, so an
   *  edit to plan.md or delta-spec.md afterwards stops the sign-off from counting. */
  signoff_plan_digest: z.string().optional(),
  /** Lightweight verify identity fields (REQ-TYPES-103, REQ-SERVICES-087, REQ-CLI-029). */
  context_id: z.string().optional(),
  baseline_revision: z.number().int().positive().optional(),
  coverage_summary: z.string().optional(),
  /** CLI-owned retry history, never a station's ordinary gate verdict. */
  escalation: EscalationRecordSchema.optional(),
  attempt_id: z.string().min(1).optional(),
  accepted: AcceptedAttemptSchema.optional(),
} as const;

/** Strict view — no index signature, so tsc's excess-property check still catches
 *  a typo'd key when a station BUILDS an entry (`prospec change log` / `verify record`
 *  construct entries from CLI input; a misspelled optional key must not silently
 *  become an unmodeled extra). Mirrors the NewChangeMetadataSchema precedent. */
export const NewQualityLogEntrySchema = z.object({
  ...QualityLogEntryShape,
  // Older entries can carry arbitrary extensions under this name. Validate only on new writes.
  advisories: z.array(z.string()).optional(),
  escalation: NewEscalationRecordSchema.optional(),
  accepted: NewAcceptedAttemptSchema.optional(),
});

/** One Entry/Exit gate record, appended per skill stage for cross-stage traceability.
 *  `result` is the gate three-state (PASS/WARN/FAIL). The structured fields below are
 *  optional and machine-aggregatable (BL — issue #61): verify writes `grade`+`dimensions`,
 *  review writes the critical/major counts. Absent keeps every existing entry valid.
 *  Loose: reads never strip unmodeled keys (see ChangeMetadataSchema). */
export const QualityLogEntrySchema = readMetadataObject(z.looseObject(QualityLogEntryShape));

/**
 * Acceptance Baseline Contract (REQ-TYPES-103).
 * Tracks scenario definitions and revisions frozen at proposal completion or amended later.
 */
export const ACCEPTANCE_ORIGINS = ['story', 'late-capture'] as const;
export type AcceptanceOrigin = (typeof ACCEPTANCE_ORIGINS)[number];

const AcceptanceScenarioShape = {
  id: z.string().min(1),
  story_id: z.string().min(1),
  text: z.string().min(1),
  source: z.string().min(1),
};

export const NewAcceptanceScenarioSchema = z.object(AcceptanceScenarioShape);
export const AcceptanceScenarioSchema = readMetadataObject(NewAcceptanceScenarioSchema.loose());
export type AcceptanceScenario = z.infer<typeof AcceptanceScenarioSchema>;
export type NewAcceptanceScenario = z.infer<typeof NewAcceptanceScenarioSchema>;

/** Canonical revision identity shared by schema validation and capture decisions. */
export function computeAcceptanceDigest(
  scenarios: readonly { id: string; text: string }[],
  version: number = 1,
): string {
  const normalized = scenarios.map((s) => ({ id: s.id, text: s.text.replace(/\r\n/g, '\n') }));
  return createHash('sha256').update(JSON.stringify({ version, scenarios: normalized })).digest('hex');
}

function refineAcceptanceRevision<T extends {
  revision: number;
  digest: string;
  captured_status: ChangeStatus;
  origin: AcceptanceOrigin;
  scenarios: readonly { id: string; text: string }[];
}>(val: T, ctx: z.RefinementCtx): void {
  if (val.digest !== computeAcceptanceDigest(val.scenarios)) {
    ctx.addIssue({ code: 'custom', message: 'digest does not match canonical scenario content', path: ['digest'] });
  }
  if (val.captured_status === 'story' && val.origin !== 'story') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'origin must be "story" when captured_status is "story"',
      path: ['origin'],
    });
  } else if (val.captured_status !== 'story' && val.origin !== 'late-capture') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'origin must be "late-capture" when captured_status is not "story"',
      path: ['origin'],
    });
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < val.scenarios.length; i++) {
    const scenario = val.scenarios[i];
    if (!scenario) continue;
    const id = scenario.id;
    if (seenIds.has(id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `duplicate scenario identity "${id}" in revision ${val.revision}`,
        path: ['scenarios', i, 'id'],
      });
    }
    seenIds.add(id);
  }
}

const AcceptanceRevisionShape = {
  revision: z.number().int().positive(),
  digest: z.string().min(1),
  previous_digest: z.string().min(1).optional(),
  captured_at: z.string().min(1),
  captured_status: z.enum(CHANGE_STATUSES),
  origin: z.enum(ACCEPTANCE_ORIGINS),
  reason: z.string().min(1),
  scenarios: z.array(AcceptanceScenarioSchema),
};

export const NewAcceptanceRevisionSchema = z
  .object({
    ...AcceptanceRevisionShape,
    scenarios: z.array(NewAcceptanceScenarioSchema),
  })
  .superRefine(refineAcceptanceRevision);

export const AcceptanceRevisionSchema = readMetadataObject(z
  .looseObject(AcceptanceRevisionShape)
  .superRefine(refineAcceptanceRevision));

export type AcceptanceRevision = z.infer<typeof AcceptanceRevisionSchema>;
export type NewAcceptanceRevision = z.infer<typeof NewAcceptanceRevisionSchema>;

function refineAcceptanceBaseline<T extends {
  revisions: readonly { revision: number; digest: string; previous_digest?: string }[];
  current_revision?: number | null;
}>(val: T, ctx: z.RefinementCtx): void {
  if (val.revisions.length === 0) {
    if (val.current_revision !== undefined && val.current_revision !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'current_revision must not point to a revision when revisions list is empty',
        path: ['current_revision'],
      });
    }
    return;
  }

  if (val.current_revision === undefined || val.current_revision === null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'current_revision must be set when revisions are present',
      path: ['current_revision'],
    });
  } else {
    const hasCurrent = val.revisions.some((r) => r.revision === val.current_revision);
    if (!hasCurrent) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `current_revision ${val.current_revision} does not exist in revisions`,
        path: ['current_revision'],
      });
    }
  }

  for (let i = 0; i < val.revisions.length; i++) {
    const rev = val.revisions[i];
    if (!rev) continue;
    const expectedRev = i + 1;
    if (rev.revision !== expectedRev) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `invalid revision chain: expected revision ${expectedRev}, got ${rev.revision}`,
        path: ['revisions', i, 'revision'],
      });
    }

    if (i === 0) {
      if (rev.previous_digest !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'first revision must not have previous_digest',
          path: ['revisions', i, 'previous_digest'],
        });
      }
    } else {
      const prevRev = val.revisions[i - 1];
      if (prevRev && rev.previous_digest !== prevRev.digest) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `invalid revision chain: revision ${rev.revision} previous_digest does not match revision ${prevRev.revision} digest`,
          path: ['revisions', i, 'previous_digest'],
        });
      }
    }
  }
}

const AcceptanceBaselineShape = {
  version: z.literal(1),
  current_revision: z.number().int().positive().nullable().optional(),
  revisions: z.array(AcceptanceRevisionSchema).default([]),
};

export const NewAcceptanceBaselineSchema = z
  .object({
    version: z.literal(1),
    current_revision: z.number().int().positive().nullable().optional(),
    revisions: z.array(NewAcceptanceRevisionSchema).default([]),
  })
  .superRefine(refineAcceptanceBaseline);

export const AcceptanceBaselineSchema = readMetadataObject(z
  .looseObject(AcceptanceBaselineShape)
  .superRefine(refineAcceptanceBaseline));

export type AcceptanceBaseline = z.infer<typeof AcceptanceBaselineSchema>;
export type NewAcceptanceBaseline = z.infer<typeof NewAcceptanceBaselineSchema>;

/** Version and scope are explicit; unknown/absent values remain readable legacy evidence. */
export const FINGERPRINT_VERSION = 'snapshot-v2';
export const EVIDENCE_SCOPE = 'repository-inputs-v2';
export const TEST_FINGERPRINT_VERSION = 'test-inputs-v1';
export const TEST_EVIDENCE_SCOPE = 'repository-inputs-without-knowledge-v1';

export const CHANGE_REVIEW_FINGERPRINT_VERSION = 'change-review-v1';
export const CHANGE_TEST_FINGERPRINT_VERSION = 'change-test-v1';
export const CHANGE_EVIDENCE_SCOPE = 'change-inputs-v1';

export const KnowledgeTestPolicySchema = z.strictObject({
  version: z.literal(1),
  excluded_path: z.string().min(1).refine(isNormalizedProjectPath, 'must be a normalized project-relative directory'),
});
export type KnowledgeTestPolicy = z.infer<typeof KnowledgeTestPolicySchema>;
export const ScopeDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const TestPolicySchema = z.discriminatedUnion('version', [
  KnowledgeTestPolicySchema,
  z.strictObject({ version: z.literal(2), scope_digest: ScopeDigestSchema }),
]);
export type TestPolicy = z.infer<typeof TestPolicySchema>;

/** The reuse policy of `test_evidence.reuse_full_run` (REQ-TYPES-121): the same change's
 *  certified full run, Knowledge included, under unchanged inputs and command. */
export const FullRunReusePolicySchema = z.strictObject({
  version: z.literal(1),
  reuse: z.literal('full-run'),
});
export type FullRunReusePolicy = z.infer<typeof FullRunReusePolicySchema>;
export const FULL_RUN_REUSE_POLICY: FullRunReusePolicy = { version: 1, reuse: 'full-run' };

export const TestEvidenceReuseSchema = z.object({
  attempt_id: z.string().min(1),
  date: z.string().min(1),
  command: z.string().min(1),
  exit_code: z.literal(0),
  test_policy: z.union([TestPolicySchema, FullRunReusePolicySchema]),
  reason: z.string().min(1),
});
export type TestEvidenceReuse = z.infer<typeof TestEvidenceReuseSchema>;

export interface TestEvidenceIdentity {
  fingerprintVersion: string;
  scope: string;
  scopeDigest?: string;
  testPolicy?: unknown;
}

const EvidenceTraceShape = {
  fingerprint_version: z.string().optional(),
  scope: z.string().optional(),
  scope_digest: z.string().optional(),
  head: z.string().optional(),
};

/** Test evidence tiers (REQ-TYPES-120): only `scoped` is ever written — an
 *  absent `tier` is a full run, so a project without a scoped command writes
 *  the same fields as before. */
export const TEST_TIERS = ['full', 'scoped'] as const;
export type TestTier = (typeof TEST_TIERS)[number];
/** A tier as the gates read it: a hand-written value outside TEST_TIERS stays
 *  readable but is accepted by no gate. */
export type RecordedTestTier = TestTier | 'unrecognized';

export const NewTestAttemptSchema = z.object({
  ...EvidenceTraceShape,
  tier: z.literal('scoped').optional(),
  test_policy: TestPolicySchema.optional(),
  id: z.string().min(1),
  outcome: z.enum(['running', 'passed', 'failed', 'unprovable', 'timeout', 'unavailable']),
  date: z.string().optional(),
  command: z.string().optional(),
  before_digest: z.string().optional(),
  after_digest: z.string().optional(),
  exit_code: z.number().int().optional(),
  signal: z.string().optional(),
  reason: z.string().optional(),
});
export const TestAttemptSchema = readMetadataObject(NewTestAttemptSchema.extend({
  test_policy: z.unknown().optional(),
  tier: z.unknown().optional(),
}).loose());
export type TestAttempt = z.infer<typeof NewTestAttemptSchema>;

export const GitOidSchema = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
export const MergeProofSchema = z.strictObject({
  version: z.literal(1),
  head: GitOidSchema,
  tip: GitOidSchema,
  ancestor: GitOidSchema,
  paths: z.array(z.string().min(1)).min(1),
  binding: z.string().regex(/^[a-f0-9]{64}$/),
});
export type MergeProof = z.infer<typeof MergeProofSchema>;
export type MergeBasis = Omit<MergeProof, 'version' | 'binding'>;

/** Machine-written review baseline (BL-066). `digest` fingerprints the reviewed
 *  code state; `date` is the ISO 8601 record date. `graded_by` is the reviewer's
 *  self-declaration of the grading context (`fresh-subagent`|`in-session`),
 *  optional so every pre-existing baseline stays valid. */
export const ReviewProvenanceSchema = readMetadataObject(z.looseObject({
  merge_proof: z.unknown().optional(),
  attempt_id: z.string().regex(/^prospec-review:[0-9a-f]{64}$/).optional(),
  ...EvidenceTraceShape,
  digest: z.string(),
  date: z.string(), // ISO 8601 date
  graded_by: z.enum(DIMENSION_GRADED_BY).optional(),
}));

/** Machine-written test baseline (written by `prospec check --record-tests`).
 *  `command` is the test command that ran, `exit_code` its result (kept even when
 *  non-zero — a failing suite is the fact the check must see), `digest` fingerprints
 *  the code state it ran against, `date` is the ISO 8601 record date. */
const TestProvenanceShape = {
  merge_proof: z.unknown().optional(),
  ...EvidenceTraceShape,
  test_policy: z.unknown().optional(),
  tier: z.unknown().optional(),
  attempt_id: z.string().optional(),
  command: z.string(),
  exit_code: z.number().int(),
  digest: z.string(),
  date: z.string(), // ISO 8601 date
};
export const TestProvenanceSchema = readMetadataObject(z.looseObject(TestProvenanceShape));

export const NewTestProvenanceSchema = z.object({
  ...TestProvenanceShape,
  merge_proof: MergeProofSchema.optional(),
  test_policy: TestPolicySchema.optional(),
  tier: z.literal('scoped').optional(),
});
export type NewTestProvenance = z.infer<typeof NewTestProvenanceSchema>;

/** Machine-written delta-spec baseline (written by `prospec check --record-review`
 *  in the same document write as `review_provenance`, so the two describe one
 *  moment). `digest` fingerprints the change's `delta-spec.md` ALONE — the whole-tree
 *  `computeChangeDigest` excludes `.prospec/`, leaving the one artifact archive copies
 *  verbatim into the trust zone unguarded. `date` is the ISO 8601 record date. */
export const DeltaSpecProvenanceSchema = readMetadataObject(z.looseObject({
  digest: z.string(),
  date: z.string(), // ISO 8601 date
}));

/** A module name as written to `related_modules` — the plain name, matching a
 *  `module-map.yaml` entry. Rejects the markdown emphasis and stray whitespace a
 *  producer picks up when it forwards a rendered table cell (`**types**`) verbatim:
 *  downstream module derivation resolves this value as a directory, so decoration
 *  silently targets a module that does not exist. Deliberately a rejection rule, not
 *  a whitelist pattern — other projects name modules in ways a regex would misjudge. */
export const BareModuleNameSchema = z
  .string()
  .min(1, 'must not be empty')
  .refine((v) => v === v.trim(), 'must not have leading or trailing whitespace')
  // `_` is NOT rejected — snake_case module names (`user_profile`) are legitimate,
  // and underscore emphasis only reads as such when it wraps the whole token.
  .refine((v) => !/[*`~]/.test(v), 'must be a bare module name, without markdown emphasis');

const AbandonmentEscalationShape = {
  trigger: z.enum(ESCALATION_TRIGGERS), ordinal: z.number().int().positive(),
};
const OverturnedPremiseShape = {
  field: z.string().min(1), value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
};
const AbandonmentShape = {
  reason: z.string().refine((value) => value.trim().length > 0, 'reason must not be blank'),
  at: z.string().min(1),
  from_status: z.enum(CHANGE_STATUSES).exclude(['archived', 'abandoned']),
  escalation: z.object(AbandonmentEscalationShape).nullable(),
  overturned: z.array(z.object(OverturnedPremiseShape)),
  premise_note: z.string(),
  manifest: z.literal(ABANDON_MANIFEST),
};
const NewAbandonmentSchema = z.object(AbandonmentShape);
const AbandonmentSchema = readMetadataObject(z.looseObject({
  ...AbandonmentShape,
  escalation: readMetadataObject(z.looseObject(AbandonmentEscalationShape)).nullable(),
  overturned: z.array(readMetadataObject(z.looseObject(OverturnedPremiseShape))),
}));

/** Field shape shared by the strict (build) and loose (read) views below. */
const ChangeMetadataShape = {
  name: z.string(),
  created_at: z.string(), // ISO 8601
  status: z.enum(CHANGE_STATUSES),
  // Written by new-story after user-confirmed complexity assessment (BL-004).
  // Optional keeps existing metadata valid; absent reads as `standard`.
  scale: z.enum(CHANGE_SCALES).optional(),
  // Absence is unspecified scope; [] preserves the caller's declaration of none.
  related_modules: z.array(BareModuleNameSchema).optional(),
  description: z.string().optional(),
  // Entry/Exit gate trail (BL-003).
  quality_log: z.array(QualityLogEntrySchema).optional(),
  plan_directions: z.array(PlanDirectionSchema).optional(),
  // Machine-written review baseline (written by `prospec check --record-review`
  // when `prospec-review` completes). `digest` is a content fingerprint of the
  // reviewed code state; the review-provenance drift check recomputes it and
  // flags the change stale when it no longer matches. Optional keeps existing
  // metadata valid and marks a change that has not been reviewed yet.
  review_provenance: ReviewProvenanceSchema.optional(),
  // Machine-written test baseline (written by `prospec check --record-tests` when
  // `prospec-verify` records the run). The test-provenance drift check recomputes
  // the digest and flags the change stale when it no longer matches, or failed when
  // `exit_code` is non-zero. Deliberately NOT part of the metadata-completeness
  // required-field floor: adding it there would retroactively fail every change
  // archived before this field existed.
  test_provenance: TestProvenanceSchema.optional(),
  test_attempt: TestAttemptSchema.optional(),
  // Machine-written delta-spec baseline (written by `prospec check --record-review`
  // alongside review_provenance). The delta-spec-provenance drift check recomputes
  // the digest and flags the change stale when it no longer matches, so a landing
  // block corrected during review cannot be reverted by an archive reading the
  // pre-review text. Like test_provenance, deliberately NOT part of the
  // metadata-completeness required-field floor — that would retroactively fail every
  // change recorded before this field existed.
  delta_spec_provenance: DeltaSpecProvenanceSchema.optional(),
  // External-tracker registration (issue #131): the tracker item this change
  // belongs to, never another change. Shape-free on purpose: prospec binds to no
  // forge, so `#131`, a full URL and another tracker's id are equally valid and
  // none has its shape judged or is verified to exist (runs of whitespace do
  // collapse — a structural guard for the display surfaces, not a shape check).
  // A pure registration convention — optional, outside the metadata-completeness
  // required-field floor, and enforced by no drift check.
  issue: z.string().optional(),
  /**
   * Versioned acceptance baseline (REQ-TYPES-103).
   * Optional keeps existing metadata valid; new story scaffolds declare the contract.
   */
  acceptance: AcceptanceBaselineSchema.optional(),
  // Missing declares a legacy change; malformed/unknown versions fail closed.
  premise_version: z.literal(1).optional(),
  retry_of: z.array(RetryLinkSchema).optional(),
  abandonment: AbandonmentSchema.optional(),
} as const;

/** Strict view — no index signature, so tsc's excess-property check still
 *  catches a typo'd key in an object literal. Use it when BUILDING metadata;
 *  the loose `ChangeMetadataSchema` below is for validating what was READ. */
export const NewChangeMetadataSchema = z.object({
  ...ChangeMetadataShape,
  abandonment: NewAbandonmentSchema.optional(),
});

/**
 * The change `metadata.yaml` contract, enforced at read AND write by
 * `lib/change-metadata.ts` — the single entry point every SDD station goes
 * through. (`archive.service` and `lib/drift-sources.ts` read leniently on
 * purpose: both scan every change directory and must report a malformed
 * record rather than throw on it.)
 *
 * Extensible objects preserve unknown fields and reject own `__proto__` before
 * projection. Retry links remain closed; opaque test policies remain readable
 * for separate adjudication. Warnings and acceptance revisions retain their
 * additive defaults. Build views keep their modeled-field type checks.
 */
export const ChangeMetadataSchema = readMetadataObject(z.looseObject(ChangeMetadataShape));

export const PremiseMetadataSchema = readMetadataObject(z.looseObject(ChangeMetadataShape).pick({
  premise_version: true, scale: true, retry_of: true, issue: true,
}));

export type ChangeMetadata = z.infer<typeof ChangeMetadataSchema>;
/** The shape a station constructs from scratch — see NewChangeMetadataSchema. */
export type NewChangeMetadata = z.infer<typeof NewChangeMetadataSchema>;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];

/** Statuses a dedicated gate mints — never reachable via `change status`:
 *  `verified` is `prospec verify record`'s grade-S/A output and `archived` is
 *  `prospec archive`'s; a direct write would bypass the quality gate. */
export const GATE_OWNED_STATUSES: readonly ChangeStatus[] = ['verified', 'archived', 'abandoned'];

/** The `<to>` values `prospec change status` accepts. */
export const STATION_SETTABLE_STATUSES: readonly ChangeStatus[] = CHANGE_STATUSES.filter(
  (s) => !GATE_OWNED_STATUSES.includes(s),
);

/**
 * True when `current` precedes `target` in the lifecycle order. Used to keep
 * status advances forward-only — re-running a planning command on an already
 * advanced change must not silently regress its status.
 */
export function isStatusBefore(
  current: string | undefined,
  target: ChangeStatus,
): boolean {
  const currentIndex =
    current === undefined ? -1 : CHANGE_STATUSES.indexOf(current as ChangeStatus);
  return currentIndex < CHANGE_STATUSES.indexOf(target);
}
export type ChangeScale = (typeof CHANGE_SCALES)[number];

/**
 * Which change artifacts each scale's contract forbids — the executable copy of
 * the Light-scale artifact matrix in `prospec/ai-knowledge/_status-lifecycle.md`
 * (a contract test pins the two together in both directions).
 *
 * `satisfies Record<ChangeScale, ...>` is load-bearing: a new `CHANGE_SCALES`
 * value must declare its row rather than silently defaulting to "forbids
 * nothing", which is how the quick path shipped with no station honouring it.
 */
export const SCALE_FORBIDDEN_ARTIFACTS = {
  quick: ['plan.md', 'delta-spec.md'],
  standard: [],
  full: [],
  backfill: ['plan.md', 'tasks.md'],
} as const satisfies Record<ChangeScale, readonly string[]>;

/** Forbidden artifacts for a change's scale; an absent or unknown scale reads as
 *  `standard`. `hasOwn` — not `??` — because an inherited key (`constructor`,
 *  `toString`) resolves truthy and would hand a caller a function to `.includes`. */
export function forbiddenArtifacts(scale: string | undefined): readonly string[] {
  if (scale !== undefined && Object.hasOwn(SCALE_FORBIDDEN_ARTIFACTS, scale)) {
    return SCALE_FORBIDDEN_ARTIFACTS[scale as ChangeScale];
  }
  return SCALE_FORBIDDEN_ARTIFACTS.standard;
}

/**
 * The change statuses `review-provenance` and `test-provenance` audit — the
 * executable copy of the Provenance audit scope table in
 * `prospec/ai-knowledge/_status-lifecycle.md` (a contract test pins the two
 * together in both directions). Both evaluators read this one registry, so the
 * two gates cannot drift into covering different windows.
 *
 * `verified` is in scope on purpose: reaching grade S/A ends neither the audit nor
 * the need to re-review. An `implemented`-only scope let code edited after verify
 * graduate REQs into the trust zone that no review round had ever seen, with both
 * gates reporting PASS.
 *
 * `archived` is absent for a different reason than `story`/`plan`/`tasks`, and it
 * is NOT an exemption: `prospec archive` moves the bundle out of
 * `.prospec/changes/`, so the collectors never enumerate such a change and no
 * verdict about it exists to give.
 */
export const PROVENANCE_AUDITED_STATUSES = [
  'implemented',
  'verified',
] as const satisfies readonly ChangeStatus[];

/** Typed `unknown` on purpose: the argument is a raw metadata field, and `has`
 *  answers honestly for `null`/`undefined` without a narrowing guard the runtime
 *  does not need — a guard mutation testing correctly reports as redundant. */
const PROVENANCE_AUDITED: ReadonlySet<unknown> = new Set(PROVENANCE_AUDITED_STATUSES);

/** Whether a change's recorded status is inside the provenance gates' audit scope.
 *  A `Set` — not an object lookup — because an inherited key (`constructor`,
 *  `toString`) resolves truthy on an object literal and would admit a change whose
 *  metadata carries a forged status. */
export function isProvenanceAudited(status: string | null | undefined): boolean {
  return PROVENANCE_AUDITED.has(status);
}

export type QualityLogEntry = z.infer<typeof QualityLogEntrySchema>;
/** The shape a station constructs from scratch — see NewQualityLogEntrySchema. */
export type NewQualityLogEntry = z.infer<typeof NewQualityLogEntrySchema>;
export type QualityDimension = z.infer<typeof QualityDimensionSchema>;
export type VerifyGrade = (typeof VERIFY_GRADES)[number];
export type ReviewProvenance = z.infer<typeof ReviewProvenanceSchema>;
export type TestProvenance = z.infer<typeof TestProvenanceSchema>;
export type DeltaSpecProvenance = z.infer<typeof DeltaSpecProvenanceSchema>;
export type DimensionAdjudicator = (typeof DIMENSION_ADJUDICATORS)[number];
export type DimensionGradedBy = (typeof DIMENSION_GRADED_BY)[number];
export type GateResult = (typeof GATE_RESULTS)[number];
