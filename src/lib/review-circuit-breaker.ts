import {
  CircuitBreakerConfigSchema,
  DEFAULT_CIRCUIT_BREAKER_CONFIG,
  EMPTY_TEST_FAILURE_STREAK,
  type CircuitBreakerConfig,
  type CircuitBreakerState,
  type EscalationReport,
  type OscillationRecord,
  type PersistentTestFailureDiagnostics,
  type TestFailureStreak,
} from '../types/cascade.js';
import { projectEscalationReport } from './escalation.js';
import {
  REVIEW_DISMISSED_STATUSES,
  REVIEW_RESOLVED_STATUSES,
  hasReviewStatus,
} from '../types/station.js';

/**
 * Count the number of state flips (transitions between true and false) in a trial history.
 */
export function countFlips(trials: readonly boolean[]): number {
  if (trials.length < 2) return 0;
  let flips = 0;
  for (let i = 1; i < trials.length; i++) {
    if (trials[i] !== trials[i - 1]) {
      flips++;
    }
  }
  return flips;
}

/**
 * Determine if a trial history exhibits an alternating oscillation pattern.
 * Default threshold is 2 flips (e.g. FAIL -> PASS -> FAIL).
 */
export function isOscillating(
  trials: readonly boolean[],
  maxFlips: number = DEFAULT_CIRCUIT_BREAKER_CONFIG.maxOscillationFlips,
): boolean {
  return countFlips(trials) >= maxFlips;
}

/**
 * In-memory circuit breaker and oscillation tracker to guard against runaway loops.
 */
export function calculateFixInducedRatio(
  findings: readonly { origin_round?: number; status?: string }[],
  roundNumber: number = 1,
  baseRound: number = 1,
): number {
  if (roundNumber <= 1 || findings.length === 0) return 0;
  const active = findings.filter(
    (f) => !hasReviewStatus(REVIEW_DISMISSED_STATUSES, f.status),
  );
  if (active.length === 0) return 0;
  const fixInduced = active.filter(
    (f) => (f.origin_round ?? baseRound) > baseRound,
  ).length;
  return fixInduced / active.length;
}

export class ReviewCircuitBreaker {
  private readonly config: CircuitBreakerConfig;
  private readonly records = new Map<string, OscillationRecord>();
  private currentReviewRounds = 0;
  private testFailureStreak: TestFailureStreak = EMPTY_TEST_FAILURE_STREAK;

  constructor(config?: Partial<CircuitBreakerConfig>) {
    this.config = CircuitBreakerConfigSchema.parse(config ?? {});
  }

  /**
   * Record a trial outcome (passed = true, failed = false) for a test or defect signature.
   */
  recordTrial(signature: string, passed: boolean): OscillationRecord {
    const existing = this.records.get(signature);
    const trials = existing ? [...existing.trials, passed] : [passed];
    const consecutiveFlips = countFlips(trials);
    const record: OscillationRecord = {
      signature,
      trials,
      consecutiveFlips,
      lastUpdated: new Date().toISOString(),
    };
    this.records.set(signature, record);
    return record;
  }

  /**
   * Get the trial history record for a signature.
   */
  getRecord(signature: string): OscillationRecord | undefined {
    return this.records.get(signature);
  }

  /**
   * Check if a specific signature is currently oscillating.
   */
  detectOscillation(signature: string): boolean {
    const record = this.records.get(signature);
    if (!record) return false;
    return record.consecutiveFlips >= this.config.maxOscillationFlips;
  }

  /**
   * Record the completion of one review/fix round.
   */
  incrementReviewRound(): number {
    this.currentReviewRounds++;
    return this.currentReviewRounds;
  }

  /**
   * Set or get the current review round number.
   */
  setReviewRound(round: number): void {
    this.currentReviewRounds = round;
  }

  getReviewRound(): number {
    return this.currentReviewRounds;
  }

  /**
   * Feed the CLI-derived streak of distinct failed test attempts `review merge`
   * has observed in a row. Replaces, never accumulates — the reducer in
   * `lib/review-merge` owns the counting and shares this breaker's threshold.
   */
  setTestFailureStreak(streak: TestFailureStreak): void {
    this.testFailureStreak = streak;
  }

  getTestFailureStreak(): TestFailureStreak {
    return this.testFailureStreak;
  }

  /** The effective persistent-failure threshold (the config's single source). */
  getMaxConsecutiveTestFailures(): number {
    return this.config.maxConsecutiveTestFailures;
  }

  /**
   * Get all signatures currently flagged as oscillating.
   */
  getOscillatingSignatures(): string[] {
    const result: string[] = [];
    for (const [signature, record] of this.records.entries()) {
      if (record.consecutiveFlips >= this.config.maxOscillationFlips) {
        result.push(signature);
      }
    }
    return result;
  }

  /**
   * Evaluate the circuit breaker state across all signatures, review rounds,
   * fix-induced ratios, and the persistent test-failure streak.
   */
  checkCircuitBreaker(options?: {
    round?: number;
    roundActivity?: boolean;
    findings?: readonly { origin_round?: number; severity?: string; status?: string; unrecognizedSeverity?: string }[];
    baseRound?: number;
  }): CircuitBreakerState {
    const roundNumber = options?.round ?? this.currentReviewRounds;
    // Pure query: the ratio is derived from the findings passed in and is never
    // written back here, so a repeated call (or one that never happens) cannot
    // double-count.
    const fixInducedRatio = options?.findings
      ? calculateFixInducedRatio(options.findings, roundNumber, options.baseRound ?? 1)
      : 0;

    const unresolvedCriticals = (options?.findings ?? []).filter(
      (f) =>
        f.severity === 'critical' &&
        !hasReviewStatus(REVIEW_RESOLVED_STATUSES, f.status),
    ).length;

    const unresolved = options?.findings?.filter(
      (finding) => !hasReviewStatus(REVIEW_RESOLVED_STATUSES, finding.status),
    );
    const converged = unresolved !== undefined && (
      unresolved.length === 0 || (options?.roundActivity === false &&
        unresolved.every((finding) => finding.unrecognizedSeverity === undefined &&
          (finding.severity === 'minor' || finding.severity === 'major')))
    );
    const oscillating = this.getOscillatingSignatures();
    let escalationReport: EscalationReport | undefined;

    // 0. Persistent test failure — judged first: with a red suite no round can
    //    merge, so the findings-based axes below have nothing new to say.
    if (this.testFailureStreak.consecutiveTestFailures >= this.config.maxConsecutiveTestFailures) {
      const diagnostics: PersistentTestFailureDiagnostics = {
        count: this.testFailureStreak.consecutiveTestFailures,
        threshold: this.config.maxConsecutiveTestFailures,
        attemptIds: [...this.testFailureStreak.testFailureAttemptIds],
      };
      escalationReport = {
        type: 'persistent_test_failure',
        message: `Review merge observed ${diagnostics.count} consecutive failed test attempts (threshold ${diagnostics.threshold}).`,
        diagnostics,
        tradeoffOptions: [],
      };
    }
    // 1. Check oscillation breaker
    else if (!converged && oscillating.length > 0) {
      escalationReport = {
        type: 'oscillation',
        message: `Oscillation detected across ${oscillating.length} signature(s): ${oscillating.join(', ')}`,
        diagnostics: {
          oscillating: oscillating.map((sig) => ({
            signature: sig,
            trials: this.records.get(sig)?.trials ?? [],
          })),
        },
        tradeoffOptions: [],
      };
    }
    // 2. Check fix-induced ratio in round > 1
    else if (!converged && roundNumber > 1 && fixInducedRatio > this.config.maxFixInducedRatio) {
      escalationReport = {
        type: 'fix_induced_threshold_exceeded',
        message: `Fix-induced defect ratio (${(fixInducedRatio * 100).toFixed(1)}%) exceeded threshold (${(this.config.maxFixInducedRatio * 100).toFixed(1)}%) in round ${roundNumber}.`,
        diagnostics: {
          round: roundNumber,
          fixInducedRatio,
          threshold: this.config.maxFixInducedRatio,
        },
        tradeoffOptions: [],
      };
    }
    // 3. Check maximum iteration rounds — only when unresolved criticals remain
    else if (roundNumber >= this.config.maxReviewRounds && unresolvedCriticals > 0) {
      escalationReport = {
        type: 'max_rounds_exceeded',
        message: `Unresolved criticals at in-loop round ${roundNumber} (critical threshold: ${this.config.maxReviewRounds}).`,
        diagnostics: {
          currentRounds: roundNumber,
          maxAllowed: this.config.maxReviewRounds,
          unresolvedCriticals,
        },
        tradeoffOptions: [],
      };
    }

    if (escalationReport !== undefined) {
      // Detection alone proves no persisted event. The sink supplies its ledger
      // anchor after persistence (or its pre-write history on a failed write).
      escalationReport = projectEscalationReport(escalationReport, {
        station: 'prospec-review', event_id: null, ordinal: 0,
      });
    }
    return {
      tripped: !!escalationReport,
      reason: escalationReport?.message,
      reviewRounds: roundNumber,
      maxReviewRounds: this.config.maxReviewRounds,
      oscillatingSignatures: escalationReport?.type === 'oscillation' ? oscillating : [],
      fixInducedRatio,
      escalationReport,
    };
  }

  /**
   * Reset the tracker state.
   */
  reset(): void {
    this.records.clear();
    this.currentReviewRounds = 0;
    this.testFailureStreak = EMPTY_TEST_FAILURE_STREAK;
  }
}
