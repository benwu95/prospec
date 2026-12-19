import type { ChangeScale, QualityDimension, VerifyGrade, GateResult } from '../types/change.js';

/**
 * The decision table and the inputs projected into Verify guidance.
 *
 * Post-#107 there is NO engine-unavailability WARN exemption class: the CLI is
 * a required file, so "the engine could not run" is a STOP before verify ever
 * grades — every WARN counts against grade A's budget. A `not-adjudicated`
 * dimension (an individual check honestly skipped, e.g. a non-git checkout)
 * still makes S unreachable and consumes the budget like any other WARN.
 *
 * The caller resolves applicability before passing dimensions here; this
 * function never re-derives scale policy or removes failed dimensions.
 */

/** Grade A tolerates at most this many budget-counted WARNs. */
export const GRADE_A_WARN_BUDGET = 2;

/** Grade C tolerates at most this many FAILed dimensions; more is D. */
export const GRADE_C_FAIL_CEILING = 2;

export const GRADE_RULES = {
  clean: 'S',
  within_budget: 'A',
  over_budget: 'B',
  within_ceiling: 'C',
  over_ceiling: 'D',
  self_cap: 'A',
  late_capture_cap: 'A',
} as const satisfies Record<string, VerifyGrade>;

export const VERIFY_KNOWLEDGE_SCOPE = { declared: 'related_modules', derived: 'delta-spec.md' } as const;
export const LATE_CAPTURE_ADVISORY_SCALES: readonly ChangeScale[] = ['standard', 'full'];

export const WARNING_RESULTS: readonly QualityDimension['result'][] = ['WARN', 'not-adjudicated'];

/**
 * Whether any judgment dimension was graded in the same context that produced
 * the change (`graded_by: in-session`). A grader validating its own reasoning is
 * not independent evidence, so this caps the grade below S (see `computeGrade`).
 * Machine dimensions never carry `graded_by`, so they never trip it.
 */
export function isSelfVerified(dimensions: QualityDimension[]): boolean {
  return dimensions.some((d) => d.graded_by === 'in-session');
}

/**
 * Re-applies the in-session cap over the full judgment set. Informational
 * rule debt does not remove its grader's context from this cap. The caller
 * passes judgment dimensions only (a machine dimension's stray `graded_by`
 * never caps).
 */
export function applySelfVerifiedCap(
  grade: VerifyGrade,
  judgmentDimensions: QualityDimension[],
): VerifyGrade {
  return grade === GRADE_RULES.clean && isSelfVerified(judgmentDimensions) ? GRADE_RULES.self_cap : grade;
}

export function computeGrade(
  dimensions: QualityDimension[],
  warnings: string[],
  lateCaptureAdvisory = false,
): VerifyGrade {
  const failCount = dimensions.filter((d) => d.result === 'FAIL').length;
  if (failCount > GRADE_C_FAIL_CEILING) return GRADE_RULES.over_ceiling;
  if (failCount > 0) return GRADE_RULES.within_ceiling;

  const warnLikeDimensions = dimensions.filter((d) => WARNING_RESULTS.includes(d.result));
  // A WARN dimension whose warning string was not spelled out still counts —
  // the budget can never be dodged by omitting the narrative.
  const effectiveWarnCount = Math.max(warnings.length, warnLikeDimensions.length);

  if (effectiveWarnCount === 0) {
    // All grade-input dimensions PASS (or genuinely not-applicable), and every
    // machine dimension was actually adjudicated — S asserts that everything
    // mechanically checkable was mechanically checked. But an in-session
    // judgment grade is a self-verification, not independent evidence, so it
    // caps at A: the cap is applied HERE (not as a WARN) so it can never push an
    // already-warned run below A — it only prevents the top grade.
    return lateCaptureAdvisory ? GRADE_RULES.late_capture_cap : applySelfVerifiedCap(GRADE_RULES.clean, dimensions);
  }
  return effectiveWarnCount <= GRADE_A_WARN_BUDGET ? GRADE_RULES.within_budget : GRADE_RULES.over_budget;
}

/** The quality_log gate three-state derived from the grade: S/A PASS, B WARN, C/D FAIL. */
export function resultForGrade(grade: VerifyGrade): GateResult {
  if (grade === 'S' || grade === 'A') return 'PASS';
  return grade === 'B' ? 'WARN' : 'FAIL';
}

/** Only S/A graduate — the `status: verified` gate `prospec-archive` looks for. */
export function gradeAdvancesStatus(grade: VerifyGrade): boolean {
  return grade === 'S' || grade === 'A';
}
