import { REVIEW_LIMIT_GUIDANCE, REVIEW_ROUNDS_MAX } from '../types/cascade.js';
import type { QualityLogEntry, ReviewScope } from '../types/change.js';
import { FullLensRoundsSchema, type ProspecConfig } from '../types/config.js';
import { PrerequisiteError } from '../types/errors.js';
import {
  hasReviewStatus, REVIEW_RESOLVED_STATUSES, type ReviewFinding, type ReviewFocus,
} from '../types/station.js';
import { isReviewCloseEntry, isReviewRoundCountsEntry } from './escalation.js';
import type { ReviewMetrics, ReviewRow } from './review-merge.js';

export type ScopedRound = ReviewScope & { round: number };

export function resolveReviewRound(
  metrics: ReviewMetrics, rows: readonly ReviewRow[], log: readonly QualityLogEntry[],
  certification?: string, round?: number, maxRounds?: number,
) {
  const closed = log.filter(isReviewCloseEntry).length;
  const loopClosedSinceLastMerge = certification !== undefined && certification !== metrics.provenanceDigest;
  const loopBase = loopClosedSinceLastMerge ? (metrics.round ?? closed) : (metrics.loopBase ?? 0);
  const current = loopClosedSinceLastMerge ? 0 : metrics.round === undefined ? undefined : metrics.round - loopBase;
  if (round !== undefined && current !== undefined && (round < Math.max(1, current) || round > current + 1)) {
    throw new PrerequisiteError(
      `--round ${round} is out of sequence: review.md records in-loop round ${current}`,
      current === 0 ? 'A new review loop starts at --round 1'
        : current >= REVIEW_ROUNDS_MAX ? REVIEW_LIMIT_GUIDANCE
        : `Pass --round ${current} to re-run the current round or --round ${current + 1} to open the next one`,
    );
  }

  let finalRoundNumber: number;
  if (round !== undefined) finalRoundNumber = loopBase + round;
  else if (loopClosedSinceLastMerge) finalRoundNumber = loopBase + 1;
  else if (metrics.round !== undefined) {
    const lastCount = log.findLastIndex(isReviewRoundCountsEntry);
    // Only legacy logs without a round anchor need the cumulative count fallback.
    const closedCurrent = lastCount < 0 ? closed >= metrics.round
      : log[lastCount]?.round === metrics.round && log.slice(lastCount + 1).some(isReviewCloseEntry);
    finalRoundNumber = metrics.round + Number(closedCurrent);
  } else if (closed > 0) finalRoundNumber = closed + 1;
  else finalRoundNumber = rows.reduce((max, row) => Math.max(max, row.origin_round ?? 1), 0) + 1;

  const inLoopRound = finalRoundNumber - loopBase;
  const sameRound = !loopClosedSinceLastMerge && metrics.round === finalRoundNumber;
  if (!Number.isSafeInteger(inLoopRound) || inLoopRound < 1 || (!sameRound && inLoopRound > REVIEW_ROUNDS_MAX)) {
    throw new PrerequisiteError('Review round exceeds the in-loop limit', REVIEW_LIMIT_GUIDANCE);
  }
  const previous = loopClosedSinceLastMerge ? undefined : metrics.scopes?.at(-1);
  if (!sameRound && previous?.major_stop && (maxRounds === undefined || maxRounds < inLoopRound)) {
    throw new PrerequisiteError('Unresolved majors reached --max-rounds',
      'Stop for human direction. Explicitly raise --max-rounds within the loop limit, re-scope or abandon.');
  }
  return { loopBase, loopClosedSinceLastMerge, finalRoundNumber, inLoopRound, sameRound, previous };
}

export function refuseFocus(reason: string): never {
  throw new PrerequisiteError(`Focused review refused: ${reason}. Run a full review`,
    'Review the cumulative diff in full and merge its findings without --focus');
}

export function validateFocus(
  focus: ReviewFocus, history: readonly ScopedRound[], loopBase: number, prefix: number,
  rows: readonly ReviewRow[], findings: readonly ReviewFinding[], attribute: (path: string) => string | null,
): void {
  for (let index = 1; index <= prefix; index++) {
    if (!history.some(r => r.round === loopBase + index && r.in_loop === index && r.mode === 'full')) {
      refuseFocus(`the first ${prefix} rounds of this loop must be full`);
    }
  }
  const outstanding = rows.filter(row => !hasReviewStatus(REVIEW_RESOLVED_STATUSES, row.status));
  const reported = new Set(findings.map(f => f.id));
  if (!outstanding.some(row => row.severity !== 'minor') ||
      outstanding.some(row => !row.id || !reported.has(row.id))) {
    refuseFocus('a required fix and explicit updates for all outstanding IDs are required');
  }
  const modules = new Set(focus.changes.map(file => attribute(file.path)));
  if (modules.size !== 1 || modules.has(null)) refuseFocus('behavioral edits must belong to one known module');
}

export function resolveFullLensRounds(config?: Pick<ProspecConfig, 'workflow'> | null): number {
  const value = FullLensRoundsSchema.safeParse(config?.workflow?.max_full_lens_rounds);
  if (!value.success) throw new PrerequisiteError('Invalid workflow.max_full_lens_rounds',
    `Set an integer from 1 to ${REVIEW_ROUNDS_MAX} in .prospec.yaml`);
  return value.data;
}

export function reviewHistory(log: readonly QualityLogEntry[] = []): ScopedRound[] {
  return log.flatMap(entry => isReviewRoundCountsEntry(entry) && entry.review_scope
    ? [{ round: entry.round!, ...entry.review_scope }] : []);
}
