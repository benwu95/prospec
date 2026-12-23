import { z } from 'zod';
import { BREAK_GLASS_PREFIX } from './status.js';
import { REVIEW_ROUNDS_MAX, ReviewLimitSchema } from './config.js';
import {
  ESCALATION_STATIONS, ESCALATION_TRIGGERS, type ChangeScale,
  type EscalationHistory, type EscalationStation, type EscalationTrigger,
} from './change.js';

/**
 * Scale driving the autonomous cascading path.
 */
export type CascadeScale = ChangeScale;

/**
 * A historical trial record for a specific defect or test signature.
 */
export const OscillationRecordSchema = z.object({
  signature: z.string(),
  trials: z.array(z.boolean()),
  consecutiveFlips: z.number().int().nonnegative(),
  lastUpdated: z.string(),
});

export type OscillationRecord = z.infer<typeof OscillationRecordSchema>;

/**
 * The inclusive bound on review/fix rounds. Single source shared by the config
 * schema, the CLI `--max-rounds` parser, and the rendered review guidance.
 */
export { REVIEW_ROUNDS_MIN, REVIEW_ROUNDS_MAX } from './config.js';
export const REVIEW_LIMIT_GUIDANCE = `A grant covers one accepted attempt within the loop limit. At in-loop round ${REVIEW_ROUNDS_MAX}, use only same-round corrections under normal gates, even with a grant. If another round is needed there, re-scope or abandon.`;

/**
 * Configuration thresholds for circuit breakers and runaway cost protection.
 */
export const CircuitBreakerConfigSchema = z.object({
  /** Maximum review/fix rounds allowed before tripping (default 3, max REVIEW_ROUNDS_MAX). */
  maxReviewRounds: ReviewLimitSchema.default(3),
  /** Maximum allowed alternating flips before tripping (default 2, e.g. fail -> pass -> fail). */
  maxOscillationFlips: z.number().int().min(1).default(2),
  /** Maximum allowed fix-induced ratio before tripping in rounds > 1 (default 0.5). */
  maxFixInducedRatio: z.number().min(0).max(1).default(0.5),
  /** Distinct failed test attempts `review merge` may observe in a row before
   *  `persistent_test_failure` trips (default 3). Independent of the round and
   *  flip caps; the bounded streak reducer saturates at this same value. */
  maxConsecutiveTestFailures: z.number().int().positive().default(3),
});

export type CircuitBreakerConfig = z.infer<typeof CircuitBreakerConfigSchema>;

export const DEFAULT_CIRCUIT_BREAKER_CONFIG = CircuitBreakerConfigSchema.parse({});

/**
 * The bounded test-failure streak `review merge` persists in review.md's metrics:
 * how many distinct failed attempts it has observed in a row, and which ids
 * (at most the effective threshold) so a replayed id inside the streak is not
 * counted twice. Legacy metrics without these fields read as the empty streak.
 */
export const TestFailureStreakSchema = z.object({
  consecutiveTestFailures: z.number().int().nonnegative(),
  testFailureAttemptIds: z.array(z.string().min(1)),
});
export type TestFailureStreak = z.infer<typeof TestFailureStreakSchema>;
export const EMPTY_TEST_FAILURE_STREAK: TestFailureStreak = {
  consecutiveTestFailures: 0,
  testFailureAttemptIds: [],
};

/** The diagnostics a `persistent_test_failure` escalation report carries. */
export const PersistentTestFailureDiagnosticsSchema = z.object({
  count: z.number().int().nonnegative(),
  threshold: z.number().int().positive(),
  attemptIds: z.array(z.string()),
});
export type PersistentTestFailureDiagnostics = z.infer<typeof PersistentTestFailureDiagnosticsSchema>;

/**
 * The handling rules the exits do not state. Fixed text carried by every decision, so
 * it arrives with the output that triggers it; its size is recorded in the
 * startup-loading baseline (`cli_guidance`).
 */
export const ESCALATION_STOP_RULE = 'Present this block to the developer and stop.';
/** Replaces the stop rule while a grant for the pending event is still available. */
export const ESCALATION_GRANTED_RULE = 'A grant authorizes one new attempt for this event; present this block and stop if that attempt escalates.';
export const ESCALATION_GRANT_RULES: readonly string[] = [
  `An observed escalation and a report warning, even one opening with "${BREAK_GLASS_PREFIX}", grant no attempt.`,
  'Replaying a recorded event consumes no grant; resolving the event expires its unused grants.',
];

/**
 * Escalation report generated when a circuit breaker trips or unrecoverable defect is hit.
 */
export const ESCALATION_EXIT_IDS = [
  'revert-and-redesign', 'manual-intervention', 're-scope', 'abandon', 'break-glass',
] as const;
export const EscalationExitSchema = z.object({
  id: z.enum(ESCALATION_EXIT_IDS), label: z.string(), description: z.string(),
});
export type EscalationExit = z.infer<typeof EscalationExitSchema>;
export const EscalationDecisionSchema = z.object({
  trigger: z.enum(ESCALATION_TRIGGERS),
  station: z.enum(ESCALATION_STATIONS),
  event_id: z.string().min(1).nullable(),
  /** Zero is possible when a first observation could not be persisted. */
  ordinal: z.number().int().nonnegative(),
  exits: z.array(EscalationExitSchema).min(1),
  recommended: z.enum(ESCALATION_EXIT_IDS),
  /** Fixed handling rules the exits do not state; text and JSON output carry the same lines. */
  handling_rules: z.array(z.string().min(1)).min(1),
}).refine((value) => value.exits.some((exit) => exit.id === value.recommended), {
  message: 'The recommendation must belong to the allowed exits', path: ['recommended'],
}).refine((value) => new Set(value.exits.map((exit) => exit.id)).size === value.exits.length, {
  message: 'Exit ids must be unique', path: ['exits'],
});
export type EscalationDecision = z.infer<typeof EscalationDecisionSchema>;

export interface ObservedEscalation {
  trigger: EscalationTrigger;
  station: EscalationStation;
  event_id: null;
  ordinal: null;
  persisted: false;
}
/** Only completed writes are true; this describes a per-file outcome, not a transaction. */
export interface PartialWriteOutcome {
  event_persisted: boolean;
  metrics_persisted: boolean;
  artifact_persisted: boolean;
  accepted_persisted: boolean;
  grant_consumed: boolean;
}
export interface EscalationFailureDetails {
  decision?: EscalationDecision;
  history: EscalationHistory;
  observed_escalation?: ObservedEscalation;
  persistence: PartialWriteOutcome;
}

export const EscalationReportSchema = z.object({
  type: z.enum(ESCALATION_TRIGGERS),
  message: z.string(),
  diagnostics: z.record(z.string(), z.unknown()).optional(),
  tradeoffOptions: z.array(z.string()),
  decision: EscalationDecisionSchema.optional(),
});

export type EscalationReport = z.infer<typeof EscalationReportSchema>;

/**
 * Runtime state of the cascading circuit breaker.
 */
export const CircuitBreakerStateSchema = z.object({
  tripped: z.boolean(),
  reason: z.string().optional(),
  reviewRounds: z.number().int().nonnegative(),
  maxReviewRounds: CircuitBreakerConfigSchema.shape.maxReviewRounds.removeDefault().optional(),
  oscillatingSignatures: z.array(z.string()),
  fixInducedRatio: z.number().optional(),
  escalationReport: EscalationReportSchema.optional(),
});

export type CircuitBreakerState = z.infer<typeof CircuitBreakerStateSchema>;

/**
 * Presentation delivered to the Tastemaker (human developer) upon reaching Verify Grade S/A.
 */
export const TastemakerPresentationSchema = z.object({
  changeName: z.string(),
  verifyGrade: z.enum(['S', 'A']),
  gitDiffSummary: z.string(),
  deltaSpecSummary: z.string(),
  verifiedAt: z.string(),
  nextStep: z.literal('human_signoff'),
});

export type TastemakerPresentation = z.infer<typeof TastemakerPresentationSchema>;
