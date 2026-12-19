import { describe, expect, it } from 'vitest';
import { ReviewFocusSchema } from '../../../src/types/station.js';
import { FullLensRoundsSchema } from '../../../src/types/config.js';
import { NewQualityLogEntrySchema, ReviewProvenanceSchema, type ReviewScope } from '../../../src/types/change.js';
import { resolveReviewRound, reviewHistory, validateFocus } from '../../../src/lib/review-scope.js';
import { parseReviewMetricsStrict, renderReviewMetricsComment, replaceReviewMetrics, reviewArtifactDigest } from '../../../src/lib/review-merge.js';
import { buildOrderedQualityLogEntry } from '../../../src/lib/change-metadata.js';

const focus = {
  changes: [{ path: 'src/one.ts', functions: ['parse'] }],
  companions: [{ path: 'README.md', kind: 'count', evidence: 'Only the generated total changed' }],
  bounded: true, contract_changed: false, predicate: 'same delimiter check', ripple: 'caller and tests',
};

describe('review scope inputs', () => {
  it('defaults to two and accepts only whole rounds within the loop', () => {
    expect(FullLensRoundsSchema.parse(undefined)).toBe(2);
    for (const value of [1, 2, 5]) expect(FullLensRoundsSchema.parse(value)).toBe(value);
    for (const value of [0, 2.5, 6, '2', null]) expect(FullLensRoundsSchema.safeParse(value).success).toBe(false);
  });

  it('requires an explicit local impact judgment and distinct normalized paths', () => {
    expect(ReviewFocusSchema.parse(focus)).toEqual(focus);
    for (const patch of [
      { contract_changed: true }, { bounded: false }, { changes: [] }, { predicate: '  ' },
      { ripple: '' }, { changes: [...focus.changes, ...focus.changes] },
      { changes: [{ path: 'README.md', functions: ['f'] }] },
      { changes: [{ path: '../escape', functions: ['f'] }] },
      { changes: [{ path: 'src/a', functions: [] }] },
      { companions: [{ path: 'a', kind: 'stamp', evidence: ' ' }] }, { unknown: true },
    ]) expect(ReviewFocusSchema.safeParse({ ...focus, ...patch }).success).toBe(false);
  });

  it('preserves typed summaries and rejects invalid receipt anchors', () => {
    const review_scope = { mode: 'full', in_loop: 1, limit: 3, prefix: 2, major_stop: false };
    const row = { skill: 'prospec-review', date: '2026-12-19', round: 1, result: 'PASS', review_scope };
    expect(NewQualityLogEntrySchema.parse(row)).toMatchObject(row);
    expect(ReviewProvenanceSchema.safeParse({ digest: 'd', date: '2026-12-19', attempt_id: 3 }).success).toBe(false);
  });
});


const full: ReviewScope = { mode: 'full', in_loop: 1, limit: 3, prefix: 2, major_stop: false };
const closed = { skill: 'prospec-review', result: 'WARN' as const, date: '2026-12-19', warnings: [] };

it('separates rollover, same-round corrections and new rounds', () => {
  const metrics = { round: 9, loopBase: 4, provenanceDigest: 'old' };
  const log = Array(9).fill(closed);
  const resolve = (round?: number, anchor = 'old') => resolveReviewRound(metrics, [], log, anchor, round);
  expect(() => resolve()).toThrow(/limit/);
  expect(() => resolve(6)).toThrow(/limit/);
  expect(resolve(5)).toMatchObject({ inLoopRound: 5, sameRound: true });
  expect(resolve(undefined, 'new')).toMatchObject({ inLoopRound: 1, finalRoundNumber: 10 });
  expect(() => resolve(2, 'new')).toThrow(/out of sequence/);
  expect(() => resolveReviewRound({}, [], [], undefined, 6)).toThrow(/limit/);
});

it('never carries duplicate closes into the next open round', () => {
  const log = [{ ...closed, round: 1 }, closed, closed, { ...closed, round: 2 }];
  expect(resolveReviewRound({ round: 2 }, [], log).sameRound).toBe(true);
});

it('requires a raised limit to advance a stopped round', () => {
  const metrics = { round: 1, scopes: [{ ...full, round: 1, limit: 1, major_stop: true }] };
  expect(() => resolveReviewRound(metrics, [], [closed], undefined)).toThrow(/--max-rounds/);
  expect(resolveReviewRound(metrics, [], [closed], undefined, 2, 2).inLoopRound).toBe(2);
  expect(resolveReviewRound(metrics, [], [closed], undefined, 1).sameRound).toBe(true);
});

it('requires a complete full prefix, all outstanding IDs and a single mapped module', () => {
  const scopes = [{ ...full, round: 1 }, { ...full, in_loop: 2, round: 2 }];
  const issue = { id: 'x', severity: 'major' as const, status: 'open', location: 'a', lens: 'correctness', summary: 's' };
  const check = (paths = ['src/a'], history = scopes, findings = [issue]) =>
    validateFocus(ReviewFocusSchema.parse({ ...focus, changes: paths.map(path => ({ path, functions: ['f'] })) }),
      history, 0, 2, [issue], findings, path => path.split('/')[0] || null);
  expect(() => check()).not.toThrow();
  expect(() => check(['src/a', 'tests/t'])).toThrow(/full/);
  expect(() => check(undefined, scopes.slice(1))).toThrow(/full/);
  expect(() => check(undefined, scopes, [])).toThrow(/full/);
});


it('binds round history into the receipt and keeps it through failure splices', () => {
  const scopes = [{ round: 1, ...full }];
  const content = renderReviewMetricsComment({ round: 1, scopes });
  const splice = replaceReviewMetrics(content, { consecutiveTestFailures: 1, testFailureAttemptIds: ['a'] });
  expect(parseReviewMetricsStrict(splice).scopes).toEqual(scopes);
  const legacy = renderReviewMetricsComment({ round: 1 });
  expect(parseReviewMetricsStrict(legacy).scopes).toBeUndefined();
  expect(reviewArtifactDigest(legacy)).not.toBe(reviewArtifactDigest(content));
  for (const invalid of [content.replace('full', 'unknown'), content.replace('round="1"', 'round="2"'),
    renderReviewMetricsComment({ round: 1, scopes: [...scopes, ...scopes] })]) {
    expect(() => parseReviewMetricsStrict(invalid)).toThrow(/scope/);
  }
});

it('projects only the summaries kept by the round counts writer', () => {
  const row = { ...closed, round: 1, review_scope: full };
  expect(buildOrderedQualityLogEntry(row)).toMatchObject({ review_scope: full });
  expect(reviewHistory([closed, row, { ...closed, round: 2 }])).toEqual([{ round: 1, ...full }]);
});
