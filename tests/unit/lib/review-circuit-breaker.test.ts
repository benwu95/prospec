import { describe, it, expect } from 'vitest';
import {
  countFlips,
  isOscillating,
  calculateFixInducedRatio,
  ReviewCircuitBreaker,
} from '../../../src/lib/review-circuit-breaker.js';
import {
  CircuitBreakerConfigSchema,
  CircuitBreakerStateSchema,
  EscalationReportSchema,
} from '../../../src/types/cascade.js';

describe('countFlips', () => {
  it('returns 0 for empty or single trial', () => {
    expect(countFlips([])).toBe(0);
    expect(countFlips([true])).toBe(0);
    expect(countFlips([false])).toBe(0);
  });

  it('counts alternating transitions correctly', () => {
    expect(countFlips([false, true, false])).toBe(2);
    expect(countFlips([true, false, true, false])).toBe(3);
    expect(countFlips([false, false, true, true])).toBe(1);
    expect(countFlips([true, true, true])).toBe(0);
  });
});

describe('isOscillating', () => {
  it('detects oscillation at or above flip threshold', () => {
    expect(isOscillating([false, true, false], 2)).toBe(true);
    expect(isOscillating([false, true], 2)).toBe(false);
    expect(isOscillating([false, false, true], 2)).toBe(false);
  });
});

describe('calculateFixInducedRatio (REQ-LIB-063)', () => {
  it('returns 0 in round 1 or for empty findings', () => {
    expect(calculateFixInducedRatio([], 1)).toBe(0);
    expect(calculateFixInducedRatio([{ origin_round: 2 }], 1)).toBe(0);
    expect(calculateFixInducedRatio([], 2)).toBe(0);
  });

  it('calculates the ratio of findings with origin_round > baseRound in rounds > 1', () => {
    const findings = [
      { origin_round: 1 },
      { origin_round: 2 },
      { origin_round: 2 },
      { origin_round: 1 },
    ];
    expect(calculateFixInducedRatio(findings, 2)).toBe(0.5); // 2 out of 4 = 50%
  });

  it('ignores dismissed findings (not-found, invalid, dropped) from ratio calculation', () => {
    const findings = [
      { origin_round: 1, status: 'open' },
      { origin_round: 2, status: 'not-found' },
      { origin_round: 2, status: 'open' },
    ];
    // 2 active findings (1 from r1, 1 from r2) -> 1/2 = 50%
    expect(calculateFixInducedRatio(findings, 2)).toBe(0.5);
  });

  it('honors baseRound in multi-loop re-reviews', () => {
    const findings = [
      { origin_round: 1, status: 'fixed' },
      { origin_round: 4, status: 'open' }, // in new loop (baseRound 4)
      { origin_round: 5, status: 'open' }, // fix-induced in new loop
    ];
    expect(calculateFixInducedRatio(findings, 5, 4)).toBe(1 / 3);
  });
});

describe('ReviewCircuitBreaker', () => {
  it('initializes untripped with default configuration', () => {
    const breaker = new ReviewCircuitBreaker();
    const state = breaker.checkCircuitBreaker();
    expect(state.tripped).toBe(false);
    expect(state.reviewRounds).toBe(0);
    expect(state.oscillatingSignatures).toEqual([]);
  });

  it('applies independent defaults, overrides and precedence to the same active snapshot', () => {
    const first = { origin_round: 1, severity: 'critical', status: 'open' };
    const later = { origin_round: 2, severity: 'minor', status: 'open' };
    const half = [first, later];
    const above = [...half, later];
    const breaker = new ReviewCircuitBreaker();
    const check = (round: number, findings = half) =>
      breaker.checkCircuitBreaker({ round, findings }).escalationReport?.type;

    expect(check(2)).toBeUndefined();
    expect(check(3)).toBe('max_rounds_exceeded');
    expect(check(4)).toBe('max_rounds_exceeded');
    expect(check(3, above)).toBe('fix_induced_threshold_exceeded');
    breaker.recordTrial('a', false);
    breaker.recordTrial('a', true);
    expect(check(3, above)).toBe('fix_induced_threshold_exceeded');
    breaker.recordTrial('a', false);
    expect(check(3, above)).toBe('oscillation');
    breaker.recordTrial('a', true);
    expect(check(4, above)).toBe('oscillation');
    expect(check(4, above.map(f => ({ ...f, status: 'fixed' })))).toBeUndefined();
    breaker.setTestFailureStreak({ consecutiveTestFailures: 3, testFailureAttemptIds: ['a', 'b', 'c'] });
    expect(check(4, above)).toBe('persistent_test_failure');

    const custom = new ReviewCircuitBreaker({ maxReviewRounds: 5, maxOscillationFlips: 3, maxFixInducedRatio: 2 / 3 });
    for (const pass of [false, true, false]) custom.recordTrial('a', pass);
    expect(custom.checkCircuitBreaker({ round: 4, findings: above })).toMatchObject({
      tripped: false, reviewRounds: 4, maxReviewRounds: 5,
    });
    expect(custom.checkCircuitBreaker({ round: 5, findings: above }).escalationReport?.type).toBe('max_rounds_exceeded');
    custom.recordTrial('a', true);
    expect(custom.checkCircuitBreaker({ round: 5, findings: above }).escalationReport?.type).toBe('oscillation');
  });

  it('validates configuration bounds via Zod schema (1-5 rounds)', () => {
    expect(() => new ReviewCircuitBreaker({ maxReviewRounds: 0 })).toThrow();
    expect(() => new ReviewCircuitBreaker({ maxReviewRounds: 6 })).toThrow();
    expect(new ReviewCircuitBreaker({ maxReviewRounds: 5 })).toBeDefined();
  });

  it('validates fix-induced ratio (0-1) bounds via Zod schema', () => {
    expect(() => new ReviewCircuitBreaker({ maxFixInducedRatio: 1.5 })).toThrow();
    expect(() => new ReviewCircuitBreaker({ maxFixInducedRatio: -0.1 })).toThrow();
    expect(new ReviewCircuitBreaker({ maxFixInducedRatio: 1 })).toBeDefined();
  });

  it('keeps no spend axis: no budget config, no spend state, no spend trigger (REQ-TYPES-089, REQ-LIB-063)', () => {
    expect(Object.keys(CircuitBreakerConfigSchema.shape)).toEqual([
      'maxReviewRounds',
      'maxOscillationFlips',
      'maxFixInducedRatio',
      'maxConsecutiveTestFailures',
    ]);
    expect(Object.keys(CircuitBreakerStateSchema.shape)).not.toContain('cumulativeSpend');
    expect(EscalationReportSchema.shape.type.options).not.toContain('spend_budget_exceeded');
    const breaker = new ReviewCircuitBreaker();
    expect('recordSpend' in breaker).toBe(false);
    expect('getCumulativeSpend' in breaker).toBe(false);
    expect(breaker.checkCircuitBreaker({ round: 2, findings: [] })).not.toHaveProperty('cumulativeSpend');
  });

  it('records trials per signature independently', () => {
    const breaker = new ReviewCircuitBreaker();
    breaker.recordTrial('test-a', false);
    breaker.recordTrial('test-a', true);
    breaker.recordTrial('test-b', false);

    expect(breaker.getRecord('test-a')?.trials).toEqual([false, true]);
    expect(breaker.getRecord('test-a')?.consecutiveFlips).toBe(1);
    expect(breaker.getRecord('test-b')?.trials).toEqual([false]);
    expect(breaker.getRecord('test-b')?.consecutiveFlips).toBe(0);
  });

  it('trips circuit breaker and generates escalation report on oscillation', () => {
    const breaker = new ReviewCircuitBreaker();
    breaker.recordTrial('defect-101', false); // FAIL
    breaker.recordTrial('defect-101', true);  // PASS
    breaker.recordTrial('defect-101', false); // FAIL (2nd flip -> oscillation)

    expect(breaker.detectOscillation('defect-101')).toBe(true);
    expect(breaker.getOscillatingSignatures()).toEqual(['defect-101']);

    const state = breaker.checkCircuitBreaker();
    expect(state.tripped).toBe(true);
    expect(state.reason).toContain('defect-101');
    expect(state.escalationReport).toBeDefined();
    expect(state.escalationReport?.type).toBe('oscillation');
    expect(state.escalationReport?.tradeoffOptions.length).toBeGreaterThan(0);
  });

  it('trips circuit breaker when fix-induced ratio exceeds threshold in round > 1 (REQ-LIB-063)', () => {
    const breaker = new ReviewCircuitBreaker({ maxFixInducedRatio: 0.5 });
    // Round 1 with 1 finding: ratio is 0
    expect(
      breaker.checkCircuitBreaker({
        round: 1,
        findings: [{ origin_round: 1 }],
      }).tripped,
    ).toBe(false);

    // Round 2 with 3 findings (2 of which are fix-induced = 66.7% > 50%)
    const state = breaker.checkCircuitBreaker({
      round: 2,
      findings: [{ origin_round: 1 }, { origin_round: 2 }, { origin_round: 2 }],
    });
    expect(state.tripped).toBe(true);
    expect(state.escalationReport?.type).toBe('fix_induced_threshold_exceeded');
    expect(state.reason).toContain('Fix-induced defect ratio');
    expect(state.escalationReport?.tradeoffOptions[0]).toContain('revert-and-redesign');
  });

  it('checkCircuitBreaker is a pure query — repeated calls do not mutate recorded state (REQ-LIB-063)', () => {
    const breaker = new ReviewCircuitBreaker({ maxFixInducedRatio: 0.5 });
    breaker.setReviewRound(2);
    const findings = [{ origin_round: 1 }, { origin_round: 2 }, { origin_round: 2 }];

    const first = breaker.checkCircuitBreaker({ round: 2, findings });
    const second = breaker.checkCircuitBreaker({ round: 2, findings });

    // Identical inputs -> identical output, and the query never advances the round.
    expect(second).toEqual(first);
    expect(breaker.getReviewRound()).toBe(2);
    expect(first.fixInducedRatio).toBeCloseTo(2 / 3);
    expect(first.escalationReport?.type).toBe('fix_induced_threshold_exceeded');
  });

  it('trips circuit breaker when review rounds reach the configured threshold with unresolved criticals', () => {
    const breaker = new ReviewCircuitBreaker({ maxReviewRounds: 3 });
    breaker.incrementReviewRound();
    breaker.incrementReviewRound();
    breaker.incrementReviewRound(); // round 3

    // Round 3 with an unresolved critical -> trips
    const state = breaker.checkCircuitBreaker({
      round: 3,
      findings: [{ severity: 'critical', status: 'open' }],
    });
    expect(state.tripped).toBe(true);
    expect(state.escalationReport?.type).toBe('max_rounds_exceeded');
    expect(state.reason).toContain('in-loop round 3 (critical threshold: 3)');
  });

  it('does NOT trip circuit breaker at the threshold when all criticals are resolved', () => {
    const breaker = new ReviewCircuitBreaker({ maxReviewRounds: 3 });
    breaker.incrementReviewRound();
    breaker.incrementReviewRound();
    breaker.incrementReviewRound(); // round 3

    // Round 3 with resolved critical -> does not trip the breaker
    const state = breaker.checkCircuitBreaker({
      round: 3,
      findings: [{ severity: 'critical', status: 'fixed' }],
    });
    expect(state.tripped).toBe(false);
  });

  it('resets tracking state upon reset()', () => {
    const breaker = new ReviewCircuitBreaker();
    breaker.recordTrial('test-x', false);
    breaker.incrementReviewRound();
    breaker.setTestFailureStreak({ consecutiveTestFailures: 1, testFailureAttemptIds: ['a'] });
    expect(breaker.getRecord('test-x')).toBeDefined();

    breaker.reset();
    expect(breaker.getRecord('test-x')).toBeUndefined();
    expect(breaker.getTestFailureStreak()).toEqual({ consecutiveTestFailures: 0, testFailureAttemptIds: [] });
    expect(breaker.checkCircuitBreaker().reviewRounds).toBe(0);
  });
});

describe('ReviewCircuitBreaker — persistent_test_failure from the observed streak (REQ-LIB-057, REQ-TYPES-086)', () => {
  it('trips at the default threshold of three with count/threshold/attempt-id diagnostics, even with no criticals in round 1', () => {
    const breaker = new ReviewCircuitBreaker();
    breaker.setTestFailureStreak({ consecutiveTestFailures: 2, testFailureAttemptIds: ['a', 'b'] });
    expect(breaker.checkCircuitBreaker({ round: 1, findings: [] }).tripped).toBe(false);
    breaker.setTestFailureStreak({ consecutiveTestFailures: 3, testFailureAttemptIds: ['a', 'b', 'c'] });
    const state = breaker.checkCircuitBreaker({ round: 1, findings: [] });
    expect(state.tripped).toBe(true);
    expect(state.escalationReport?.type).toBe('persistent_test_failure');
    expect(state.escalationReport?.diagnostics).toEqual({ count: 3, threshold: 3, attemptIds: ['a', 'b', 'c'] });
    expect(state.escalationReport?.message).toMatch(/3 .*3/);
    expect(state.escalationReport?.tradeoffOptions.join(' ')).toContain('ESCALATE_TO_HUMAN');
    expect(state.oscillatingSignatures).toEqual([]);
  });

  it('uses the configured threshold: four distinct failures trip at four, three do not', () => {
    const breaker = new ReviewCircuitBreaker({ maxConsecutiveTestFailures: 4 });
    breaker.setTestFailureStreak({ consecutiveTestFailures: 3, testFailureAttemptIds: ['a', 'b', 'c'] });
    expect(breaker.checkCircuitBreaker().tripped).toBe(false);
    breaker.setTestFailureStreak({ consecutiveTestFailures: 4, testFailureAttemptIds: ['a', 'b', 'c', 'd'] });
    const state = breaker.checkCircuitBreaker();
    expect(state.tripped).toBe(true);
    expect(state.escalationReport?.diagnostics).toMatchObject({ count: 4, threshold: 4 });
  });

  it('rejects a non-positive-integer threshold through the shared schema', () => {
    expect(() => new ReviewCircuitBreaker({ maxConsecutiveTestFailures: 0 })).toThrow();
    expect(() => new ReviewCircuitBreaker({ maxConsecutiveTestFailures: 2.5 })).toThrow();
  });

  it('keeps reporting while the threshold remains reached, and a green reset clears only the test input', () => {
    const breaker = new ReviewCircuitBreaker();
    breaker.incrementReviewRound();
    breaker.setTestFailureStreak({ consecutiveTestFailures: 3, testFailureAttemptIds: ['a', 'b', 'c'] });
    expect(breaker.checkCircuitBreaker().escalationReport?.type).toBe('persistent_test_failure');
    expect(breaker.checkCircuitBreaker().escalationReport?.type).toBe('persistent_test_failure');
    breaker.setTestFailureStreak({ consecutiveTestFailures: 0, testFailureAttemptIds: [] });
    const state = breaker.checkCircuitBreaker();
    expect(state.tripped).toBe(false);
    expect(state.reviewRounds).toBe(1);
    expect(breaker.getTestFailureStreak()).toEqual({ consecutiveTestFailures: 0, testFailureAttemptIds: [] });
  });

  it('outranks the findings-based breakers: a red suite is reported before oscillation', () => {
    const breaker = new ReviewCircuitBreaker();
    breaker.recordTrial('defect-1', false);
    breaker.recordTrial('defect-1', true);
    breaker.recordTrial('defect-1', false);
    expect(breaker.detectOscillation('defect-1')).toBe(true);
    breaker.setTestFailureStreak({ consecutiveTestFailures: 3, testFailureAttemptIds: ['a', 'b', 'c'] });
    expect(breaker.checkCircuitBreaker().escalationReport?.type).toBe('persistent_test_failure');
  });
});
