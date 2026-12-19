import { assessPlanDirection, compareDirections, directionRequest, latestDirection } from '../../../src/lib/plan-direction.js';
import { reduceEscalationHistory } from '../../../src/lib/escalation.js';
import { describe, expect, it } from 'vitest';
import { ChangeMetadataSchema, type ChangeMetadata } from '../../../src/types/change.js';
import { PLAN_VERIFIER_DIMENSIONS, VERIFIER_REPORT_SCHEMAS } from '../../../src/types/station.js';
import { buildOrderedQualityLogEntry } from '../../../src/lib/change-metadata.js';

const meta: ChangeMetadata = { name: 'example', status: 'plan', created_at: '2026-12-19' };
const hash = 'a'.repeat(64);
const direction = {
  request_id: hash, selected_option: 'option-b', plan_sha256: hash, delta_sha256: hash, mandatory: [],
} as const;

describe('direction evidence', () => {
  it('keeps metadata backwards compatible but rejects malformed history', () => {
    expect(ChangeMetadataSchema.parse(meta)).toEqual(meta);
    expect(ChangeMetadataSchema.safeParse({ ...meta, plan_directions: [{ kind: 'answer' }] }).success).toBe(false);
  });

  it('allows closed evidence on plan reports only', () => {
    const report = {
      verdict: 'PASS', evidence: 'checked', direction,
      dimensions: Object.fromEntries(PLAN_VERIFIER_DIMENSIONS.map(key => [key, { result: 'PASS', rationale: 'checked' }])),
    };
    const plan = VERIFIER_REPORT_SCHEMAS['prospec-plan'];
    expect(plan.parse(report)).toEqual(report);
    for (const bad of [{ mandatory: [' '] }, { request_id: '' }, { plan_sha256: 'bad' }, { extra: true }]) {
      expect(plan.safeParse({ ...report, direction: { ...direction, ...bad } }).success).toBe(false);
    }
  });

  it('persists evidence with verifier provenance', () => {
    expect(buildOrderedQualityLogEntry({
      skill: 'prospec-plan', date: meta.created_at, result: 'PASS', warnings: [], verifier_kind: 'full',
      direction: { ...direction, mandatory: [] },
    })).toHaveProperty('direction', direction);
  });
});

describe('plan authorization identity', () => {
  const files = { candidates: [], decision: null };
  const history = reduceEscalationHistory([], 3);
  const comparison = compareDirections(meta, files)!;
  const request = directionRequest(meta, comparison, 'keep API', false);
  const answer = { kind: 'answer', request_id: request.request_id, selected_option: 'plan', note: 'yes' } as const;
  const answered = { ...meta, plan_directions: [request, answer] };
  const assess = (metadata: ChangeMetadata, paused = true) =>
    assessPlanDirection(metadata, paused, history, hash, compareDirections(metadata, files));

  it('separates an optional first pause from a required new decision', () => {
    expect(assess(meta)).toMatchObject({ state: 'choice' });
    expect(assess({ ...meta, plan_directions: [request] }, false).state).toBe('unneeded');
    expect(assess(answered, false)).toMatchObject({ state: 'verify', selection: 'plan' });
    const next = directionRequest(answered, comparison, 'keep API', true);
    expect(next.request_id).not.toBe(request.request_id);
    const changed = { ...answered, plan_directions: [...answered.plan_directions, next] };
    expect(latestDirection(changed).selection).toBeUndefined();
    expect(assess(changed, false).state).toBe('choice');
  });

  it('never falls back to a single plan for broken or missing required comparisons', () => {
    expect(compareDirections({ ...meta, scale: 'full' }, files)).toBeUndefined();
    expect(compareDirections(meta, { ...files, decision: { file: 'decision.json', content: null } })).toBeUndefined();
    expect(assess({ ...answered, scale: 'full' }, false)).toMatchObject({ state: 'choice', stale: true });
    expect(assess({ ...answered, name: 'copied' }).state).toBe('choice');
  });
});
