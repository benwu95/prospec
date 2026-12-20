import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHANGE_SCALES,
  MergeProofSchema,
  TestPolicySchema,
  NewTestAttemptSchema,
  TestAttemptSchema,
  TestProvenanceSchema,
  NewTestProvenanceSchema,
  computeAcceptanceDigest,
  CHANGE_STATUSES,
  ChangeMetadataSchema,
  PremiseMetadataSchema,
  NewChangeMetadataSchema,
  PROVENANCE_AUDITED_STATUSES,
  QualityDimensionSchema,
  SCALE_FORBIDDEN_ARTIFACTS,
  VERIFY_GRADES,
  NewQualityLogEntrySchema,
  QualityLogEntrySchema,
  forbiddenArtifacts,
  isProvenanceAudited,
} from '../../../src/types/change.js';
import { parseYaml } from '../../../src/lib/yaml-utils.js';
import type {
  ChangeMetadata,
  NewChangeMetadata,
  NewQualityLogEntry,
} from '../../../src/types/change.js';

const base = {
  name: 'x',
  created_at: '2026-06-07T00:00:00Z',
  status: 'plan' as const,
};

describe('metadata extensibility boundaries', () => {
  function fixture() {
    const scenarios = [{ id: 'US-1.1', story_id: 'US-1', text: 'WHEN a, THEN b', source: 'proposal.md' }];
    return {
      ...base,
      quality_log: [{
        skill: 'prospec-review', date: 'today', result: 'PASS', warnings: [],
        dimensions: [{ name: 'tasks', result: 'PASS' }],
        escalation: { event_id: 'e1', station: 'prospec-review', kind: 'trigger', trigger: 'oscillation' },
        accepted: { request_id: 'r1' },
      }],
      review_provenance: { digest: 'r', date: 'today' },
      test_provenance: { command: 'node --test', exit_code: 0, digest: 't', date: 'today' },
      delta_spec_provenance: { digest: 'd', date: 'today' },
      test_attempt: { id: 'a1', outcome: 'passed' },
      acceptance: {
        version: 1, current_revision: 1,
        revisions: [{
          revision: 1, digest: computeAcceptanceDigest(scenarios), captured_at: 'today',
          captured_status: 'story', origin: 'story', reason: 'freeze', scenarios,
        }],
      },
      abandonment: {
        reason: 'stop', at: 'today', from_status: 'plan',
        escalation: { trigger: 'oscillation', ordinal: 1 },
        overturned: [{ field: 'problem', value: 'old' }], premise_note: '', manifest: 'preservation/manifest.json',
      },
    };
  }

  const paths: (string | number)[][] = [
    [], ['quality_log', 0], ['quality_log', 0, 'dimensions', 0],
    ['quality_log', 0, 'escalation'], ['quality_log', 0, 'accepted'],
    ['review_provenance'], ['test_provenance'], ['delta_spec_provenance'], ['test_attempt'],
    ['acceptance'], ['acceptance', 'revisions', 0], ['acceptance', 'revisions', 0, 'scenarios', 0],
    ['abandonment'], ['abandonment', 'escalation'], ['abandonment', 'overturned', 0],
  ];
  const cases = paths.map((keys) => ({ label: keys.join('.') || 'root', keys }));
  const at = (value: unknown, keys: (string | number)[]) =>
    keys.reduce<unknown>((node, key) => (node as Record<string | number, unknown>)[key], value) as Record<string, unknown>;

  it.each(cases)('preserves ordinary extension values at $label', ({ keys }) => {
    const input = fixture();
    const extra = Object.fromEntries([['__proto__', { opaque: true }], ['nested', ['kept']]]);
    Object.assign(at(input, keys), { extension: extra, constructor: 'kept', prototype: { kept: true } });
    const output = ChangeMetadataSchema.parse(input);
    expect(at(output, keys)).toMatchObject({ extension: extra, constructor: 'kept', prototype: { kept: true } });
    expect(Object.hasOwn(at(output, keys).extension as object, '__proto__')).toBe(true);
  });

  it.each(cases)('rejects a reserved own key before projection at $label', ({ keys }) => {
    const input = fixture();
    Object.defineProperty(at(input, keys), '__proto__', { value: { keep: true }, enumerable: true });
    const result = ChangeMetadataSchema.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.path).toEqual([...keys, '__proto__']);
  });

  it.each([
    { kind: 'trigger', trigger: 'oscillation' },
    { kind: 'resolve' },
    { kind: 'override', grant_id: 'g1', reason: 'approved' },
    { kind: 'consume', grant_id: 'g1', attempt_id: 'a1' },
  ])('preserves extension data in escalation $kind', (variant) => {
    const input = fixture();
    Object.assign(input.quality_log[0]!, {
      escalation: { event_id: 'e1', station: 'prospec-review', ...variant, extension: { kept: true } },
    });
    expect(ChangeMetadataSchema.parse(input).quality_log?.[0]?.escalation).toMatchObject({ ...variant, extension: { kept: true } });
  });

  it.each(['value', 7, null])('rejects reserved keys regardless of their value: %j', (value) => {
    const input = { ...fixture(), ...Object.fromEntries([['__proto__', value]]) };
    expect(Object.hasOwn(input, '__proto__')).toBe(true);
    expect(ChangeMetadataSchema.safeParse(input).success).toBe(false);
  });

  it('retains opaque policy descriptors while the recognized policy contract stays closed', () => {
    const policy = Object.fromEntries([['version', 2], ['__proto__', { future: true }]]);
    const input = fixture();
    Object.assign(input.test_attempt, { test_policy: policy });
    Object.assign(input.test_provenance, { test_policy: policy });
    const output = ChangeMetadataSchema.parse(input);
    expect(output.test_attempt?.test_policy).toEqual(policy);
    expect(output.test_provenance?.test_policy).toEqual(policy);
    expect(Object.hasOwn(output.test_attempt?.test_policy as object, '__proto__')).toBe(true);
    expect(TestPolicySchema.safeParse({ version: 1, excluded_path: 'prospec/ai-knowledge', extra: true }).success).toBe(false);
  });

  it('keeps retry link identities closed', () => {
    const input = { ...fixture(), retry_of: [{ archive: '2026-11-03-old', digest: 'a'.repeat(64), extension: true }] };
    const result = ChangeMetadataSchema.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.path).toEqual(['retry_of', 0]);
  });

  it.each([
    {}, { scale: 'standard' }, { quality_log: 'legacy', created_at: null, status: 'old' },
    { premise_version: 2 }, { scale: 'unknown' }, { issue: 7 },
    { retry_of: [{ archive: '2026-11-03-old', digest: 'a'.repeat(64) }] },
    { retry_of: [{ archive: '2026-11-03-old', digest: 'invalid' }] },
    { retry_of: [{ archive: '2026-11-03-old', digest: 'a'.repeat(64), extra: true }] },
  ])('keeps the premise reader narrow for %j', (input) => {
    const expected = NewChangeMetadataSchema.pick({ premise_version: true, scale: true, retry_of: true, issue: true }).loose().safeParse(input);
    const actual = PremiseMetadataSchema.safeParse(input);
    expect(actual.success).toBe(expected.success);
    if (actual.success && expected.success) expect(actual.data).toEqual(expected.data);
  });
});

describe('ChangeMetadataSchema quality_log', () => {
  it('accepts metadata with a quality_log entry', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [
        {
          skill: 'prospec-plan',
          date: '2026-06-07',
          result: 'WARN',
          warnings: ['TDD strategy not explicit'],
        },
      ],
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.quality_log?.[0]?.result).toBe('WARN');
  });

  it('accepts metadata without quality_log (backward compatible)', () => {
    expect(ChangeMetadataSchema.safeParse(base).success).toBe(true);
  });

  it('validates a well-formed quality_log shape', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [{ skill: 's', date: 'd', result: 'PASS', warnings: [] }],
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.quality_log).toHaveLength(1);
  });

  it('accepts lifecycle statuses including implemented', () => {
    for (const s of ['story', 'plan', 'tasks', 'implemented', 'verified', 'archived']) {
      expect(
        ChangeMetadataSchema.safeParse({ ...base, status: s }).success,
      ).toBe(true);
    }
  });

  it('rejects a result outside PASS/WARN/FAIL (no fourth state)', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [{ skill: 's', date: 'd', result: 'INFO', warnings: [] }],
    });
    expect(r.success).toBe(false);
  });
});

describe('ChangeMetadataSchema scale (REQ-TYPES-026)', () => {
  it('exposes exactly the four scale levels (incl. promotion-time backfill)', () => {
    expect(CHANGE_SCALES).toEqual(['quick', 'standard', 'full', 'backfill']);
  });

  it('accepts each valid scale value', () => {
    for (const scale of CHANGE_SCALES) {
      const r = ChangeMetadataSchema.safeParse({ ...base, scale });
      expect(r.success).toBe(true);
      if (r.success) expect(r.data.scale).toBe(scale);
    }
  });

  it('rejects a scale outside the enum', () => {
    expect(
      ChangeMetadataSchema.safeParse({ ...base, scale: 'medium' }).success,
    ).toBe(false);
  });

  it('accepts metadata without scale (backward compatible, treated as standard)', () => {
    const r = ChangeMetadataSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.scale).toBeUndefined();
  });
});

describe('SCALE_FORBIDDEN_ARTIFACTS (REQ-TYPES-074)', () => {
  it('covers every scale — a new CHANGE_SCALES value cannot default to forbidding nothing', () => {
    expect(Object.keys(SCALE_FORBIDDEN_ARTIFACTS).sort()).toEqual([...CHANGE_SCALES].sort());
  });

  it('forbids the plan artifacts under quick', () => {
    expect([...forbiddenArtifacts('quick')].sort()).toEqual(['delta-spec.md', 'plan.md']);
  });

  it('forbids plan.md and tasks.md under backfill', () => {
    expect([...forbiddenArtifacts('backfill')].sort()).toEqual(['plan.md', 'tasks.md']);
  });

  it('forbids nothing under standard or full', () => {
    expect(forbiddenArtifacts('standard')).toEqual([]);
    expect(forbiddenArtifacts('full')).toEqual([]);
  });

  it('reads an absent scale as standard', () => {
    expect(forbiddenArtifacts(undefined)).toEqual([]);
  });

  it('reads an unknown scale as standard', () => {
    expect(forbiddenArtifacts('medium')).toEqual([]);
  });

  // An inherited key resolves truthy on a plain object literal, so a `??` fallback
  // would hand the caller `Object.prototype.constructor` — and every call site
  // does `.includes(...)` on the result.
  it.each(['constructor', 'toString', '__proto__'])(
    'reads the prototype key %s as standard, never as an inherited member',
    (key) => {
      const result = forbiddenArtifacts(key);
      expect(Array.isArray(result)).toBe(true);
      expect(result).toEqual([]);
      expect(() => result.includes('plan.md')).not.toThrow();
    },
  );
});

describe('PROVENANCE_AUDITED_STATUSES (REQ-TYPES-075)', () => {
  it('audits implemented AND verified — the window verify opens stays inside the scope', () => {
    expect([...PROVENANCE_AUDITED_STATUSES].sort()).toEqual(['implemented', 'verified']);
  });

  it('names only real lifecycle statuses', () => {
    for (const status of PROVENANCE_AUDITED_STATUSES) {
      expect(CHANGE_STATUSES).toContain(status);
    }
  });

  // Absent for a different reason than the pre-review statuses: archive has moved
  // the bundle out of `.prospec/changes/`, so no collector can enumerate it and no
  // verdict exists to give. Recording it as an "exemption" would misdescribe that.
  it('leaves archived out of the registry', () => {
    expect([...PROVENANCE_AUDITED_STATUSES]).not.toContain('archived');
  });

  it.each([...PROVENANCE_AUDITED_STATUSES])('reports %s as audited', (status) => {
    expect(isProvenanceAudited(status)).toBe(true);
  });

  it.each(['story', 'plan', 'tasks', 'archived'])(
    'reports %s as unaudited',
    (status) => {
      expect(isProvenanceAudited(status)).toBe(false);
    },
  );

  it.each([null, undefined, '', 'IMPLEMENTED', 'verify'])(
    'reports the non-status %s as unaudited',
    (value) => {
      expect(isProvenanceAudited(value)).toBe(false);
    },
  );

  // Membership goes through a Set, never a plain-object lookup: an inherited key
  // resolves truthy on an object literal, which would admit a change whose
  // metadata carries a forged status — the trap `forbiddenArtifacts` guards above.
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'reports the prototype key %s as unaudited',
    (key) => {
      expect(isProvenanceAudited(key)).toBe(false);
    },
  );
});

describe('ChangeMetadataSchema quality_log structured fields (issue #61)', () => {
  it('accepts a verify entry carrying grade + dimensions', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      status: 'verified',
      quality_log: [
        {
          skill: 'prospec-verify',
          date: '2026-07-05',
          result: 'PASS',
          warnings: [],
          grade: 'A',
          dimensions: [
            { name: 'tasks', result: 'PASS' },
            { name: 'spec-compliance', result: 'WARN' },
          ],
        },
      ],
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.quality_log?.[0]?.grade).toBe('A');
      expect(r.data.quality_log?.[0]?.dimensions).toHaveLength(2);
    }
  });

  it('accepts a review entry carrying criticals/majors counts', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [
        {
          skill: 'prospec-review',
          date: '2026-07-05',
          result: 'WARN',
          warnings: [],
          criticals_found: 2,
          criticals_fixed: 2,
          majors: 3,
        },
      ],
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.quality_log?.[0]?.criticals_fixed).toBe(2);
  });

  it('accepts an entry omitting all structured fields (backward compatible)', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [{ skill: 'prospec-plan', date: 'd', result: 'PASS', warnings: [] }],
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.quality_log?.[0]?.grade).toBeUndefined();
      expect(r.data.quality_log?.[0]?.criticals_found).toBeUndefined();
    }
  });

  it('keeps result strictly PASS/WARN/FAIL — a grade never goes in result', () => {
    // The grade lives in `grade`; `result` must reject an S/A/B/C/D value.
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [{ skill: 'prospec-verify', date: 'd', result: 'S', warnings: [] }],
    });
    expect(r.success).toBe(false);
  });

  it('rejects a grade outside S/A/B/C/D', () => {
    expect(VERIFY_GRADES).toEqual(['S', 'A', 'B', 'C', 'D']);
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [{ skill: 'prospec-verify', date: 'd', result: 'PASS', warnings: [], grade: 'E' }],
    });
    expect(r.success).toBe(false);
  });

  it('rejects a negative or non-integer critical count', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [{ skill: 'prospec-review', date: 'd', result: 'PASS', warnings: [], criticals_found: -1 }],
    });
    expect(r.success).toBe(false);
    const fractional = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [{ skill: 'prospec-review', date: 'd', result: 'PASS', warnings: [], majors: 1.5 }],
    });
    expect(fractional.success).toBe(false);
  });
});

describe('QualityLogEntrySchema round field (REQ-TYPES-022, issue #274)', () => {
  it('accepts non-negative integer round (including 0)', () => {
    for (const round of [0, 1, 42]) {
      const entry: NewQualityLogEntry = {
        skill: 'prospec-review',
        date: '2026-09-19',
        result: 'PASS',
        warnings: [],
        round,
      };
      const parsed = NewQualityLogEntrySchema.safeParse(entry);
      expect(parsed.success).toBe(true);
      if (parsed.success) expect(parsed.data.round).toBe(round);

      const meta = ChangeMetadataSchema.safeParse({
        ...base,
        quality_log: [entry],
      });
      expect(meta.success).toBe(true);
      if (meta.success) expect(meta.data.quality_log?.[0]?.round).toBe(round);
    }
  });

  it('accepts omitting round (backward compatible legacy and close shapes)', () => {
    const entry: NewQualityLogEntry = {
      skill: 'prospec-review',
      date: '2026-09-19',
      result: 'PASS',
      warnings: [],
    };
    const parsed = NewQualityLogEntrySchema.safeParse(entry);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.round).toBeUndefined();

    const meta = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [entry],
    });
    expect(meta.success).toBe(true);
    if (meta.success) expect(meta.data.quality_log?.[0]?.round).toBeUndefined();
  });

  it('rejects negative, fractional, or non-integer round in NewQualityLogEntrySchema', () => {
    expect(
      NewQualityLogEntrySchema.safeParse({
        skill: 'prospec-review',
        date: '2026-09-19',
        result: 'PASS',
        round: -1,
      }).success,
    ).toBe(false);

    expect(
      NewQualityLogEntrySchema.safeParse({
        skill: 'prospec-review',
        date: '2026-09-19',
        result: 'PASS',
        round: 1.5,
      }).success,
    ).toBe(false);

    expect(
      NewQualityLogEntrySchema.safeParse({
        skill: 'prospec-review',
        date: '2026-09-19',
        result: 'PASS',
        round: '1' as unknown as number,
      }).success,
    ).toBe(false);
  });

  it('rejects invalid round in ChangeMetadataSchema', () => {
    expect(
      ChangeMetadataSchema.safeParse({
        ...base,
        quality_log: [
          {
            skill: 'prospec-review',
            date: '2026-09-19',
            result: 'PASS',
            round: -1,
          },
        ],
      }).success,
    ).toBe(false);
  });
});


// Verbatim copies of archived metadata written before the escaped-defect
// registration and the verify spend self-report were removed (#303).
const legacyFixture = (name: string): Record<string, unknown> =>
  parseYaml(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/legacy-metadata', name), 'utf8'));

describe('legacy introduced_by (REQ-TYPES-058 removed, REQ-TYPES-066)', () => {
  const legacy = legacyFixture('relax-readme-marker-adjacency.yaml');

  it('a real archived change carrying introduced_by still validates, the key read through untouched', () => {
    expect(legacy.introduced_by).toBe('2026-09-01-standardize-module-readme-format');
    const r = ChangeMetadataSchema.safeParse(legacy);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.introduced_by).toBe('2026-09-01-standardize-module-readme-format');
  });

  it('the build view declares no such field: it strips the key rather than modelling it', () => {
    const built = NewChangeMetadataSchema.parse(legacy);
    expect(built).not.toHaveProperty('introduced_by');
    expect(built.issue).toBe('#263');
  });

  it('the canonical field order has no introduced_by slot: test_attempt → delta_spec_provenance → issue', () => {
    const order = Object.keys(NewChangeMetadataSchema.shape);
    expect(order).not.toContain('introduced_by');
    const at = order.indexOf('test_attempt');
    expect(order.slice(at, at + 3)).toEqual(['test_attempt', 'delta_spec_provenance', 'issue']);
  });
});

describe('ChangeMetadataSchema issue (external-tracker registration, issue #131)', () => {
  it('accepts a change naming the tracker item it belongs to', () => {
    const r = ChangeMetadataSchema.safeParse({ ...base, issue: '#131' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.issue).toBe('#131');
  });

  it('accepts metadata without issue (backward compatible)', () => {
    const r = ChangeMetadataSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.issue).toBeUndefined();
  });

  // Shape-free by contract: prospec binds to no forge, so a hash ref, a full
  // URL and another tracker's id are all equally valid and none is normalized.
  it.each([
    ['#125', 'a bare hash reference'],
    ['https://github.com/benwu95/prospec/issues/131', 'a full URL'],
    ['ABC-123', 'another tracker id'],
  ])('accepts %s verbatim (%s)', (value) => {
    const r = ChangeMetadataSchema.safeParse({ ...base, issue: value });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.issue).toBe(value);
  });

  it('rejects a non-string issue — the value is free-form text, not a number', () => {
    expect(ChangeMetadataSchema.safeParse({ ...base, issue: 131 }).success).toBe(false);
  });
});

describe('QualityDimensionSchema result vocabulary (REQ-TYPES-064)', () => {
  const entry = (result: string) => ({
    ...base,
    quality_log: [
      {
        skill: 'prospec-verify',
        date: '2026-07-06',
        result: 'PASS',
        warnings: [],
        grade: 'A',
        dimensions: [{ name: 'delta-spec-compliance', result }],
      },
    ],
  });

  // /prospec-verify mandates `not-applicable` for a dimension its scale skips
  // (quick has no delta-spec, backfill no tasks.md) and forbids reporting it as
  // PASS. A three-state-only dimension schema would reject correct metadata.
  it.each(['PASS', 'WARN', 'FAIL', 'not-applicable', 'not-adjudicated'])(
    'accepts the dimension result %s',
    (r) => {
      expect(ChangeMetadataSchema.safeParse(entry(r)).success).toBe(true);
    },
  );

  it('still rejects a grade leaking into a dimension result', () => {
    expect(ChangeMetadataSchema.safeParse(entry('A')).success).toBe(false);
  });

  it('keeps the gate result a strict three-state — not-applicable is dimension-only', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [
        { skill: 'prospec-verify', date: '2026-07-06', result: 'not-applicable', warnings: [] },
      ],
    });
    expect(r.success).toBe(false);
  });

  // `not-adjudicated` (engine could not run) must stay distinct from
  // `not-applicable` (dimension is moot) — and neither may leak to the gate.
  it('keeps not-adjudicated out of the gate result too', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [
        { skill: 'prospec-verify', date: '2026-07-06', result: 'not-adjudicated', warnings: [] },
      ],
    });
    expect(r.success).toBe(false);
  });
});

describe('QualityDimensionSchema adjudicator', () => {
  const dim = (adjudicator?: string) => ({
    ...base,
    quality_log: [
      {
        skill: 'prospec-verify',
        date: '2026-07-28',
        result: 'PASS',
        warnings: [],
        grade: 'A',
        dimensions: [{ name: 'task-completion', result: 'PASS', ...(adjudicator === undefined ? {} : { adjudicator }) }],
      },
    ],
  });

  it.each(['machine', 'judgment'])('accepts adjudicator %s', (a) => {
    const r = ChangeMetadataSchema.safeParse(dim(a));
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.quality_log?.[0]?.dimensions?.[0]?.adjudicator).toBe(a);
  });

  it('accepts a dimension with no adjudicator (entries written before the field existed)', () => {
    expect(ChangeMetadataSchema.safeParse(dim()).success).toBe(true);
  });

  it('rejects an invented adjudicator', () => {
    expect(ChangeMetadataSchema.safeParse(dim('vibes')).success).toBe(false);
  });
});

describe('QualityDimensionSchema grading context (graded_by / executor, REQ-TYPES-022)', () => {
  const dim = (extra: Record<string, unknown>) => ({
    ...base,
    quality_log: [
      {
        skill: 'prospec-verify',
        date: '2026-08-22',
        result: 'PASS',
        warnings: [],
        grade: 'A',
        dimensions: [{ name: 'delta-spec-compliance', result: 'PASS', adjudicator: 'judgment', ...extra }],
      },
    ],
  });

  it.each(['fresh-subagent', 'in-session'])('accepts graded_by %s', (g) => {
    const r = ChangeMetadataSchema.safeParse(dim({ graded_by: g }));
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.quality_log?.[0]?.dimensions?.[0]?.graded_by).toBe(g);
  });

  it('rejects an invented graded_by', () => {
    expect(ChangeMetadataSchema.safeParse(dim({ graded_by: 'myself' })).success).toBe(false);
  });

  it('accepts optional executor (free string)', () => {
    const r = ChangeMetadataSchema.safeParse(
      dim({ graded_by: 'fresh-subagent', executor: 'opus-tier, fresh subagent' }),
    );
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.quality_log?.[0]?.dimensions?.[0]?.executor).toBe('opus-tier, fresh subagent');
  });

  it('declares no spend field, while a real pre-existing entry carrying dimensions[].spend still validates through the loose view', () => {
    expect(QualityDimensionSchema.parse({ name: 'tasks', result: 'PASS', spend: { legacy: true } }).spend).toEqual({ legacy: true });
    const legacy = legacyFixture('normalize-executor-labels-and-stats.yaml');
    const r = ChangeMetadataSchema.safeParse(legacy);
    expect(r.success).toBe(true);
    if (!r.success) return;
    const spent = (r.data.quality_log ?? []).flatMap((e) => e.dimensions ?? []).filter((d) => 'spend' in d);
    expect(spent.length).toBeGreaterThan(0);
    expect(spent[0]).toMatchObject({ spend: 135000 });
    // no longer validated: a legacy value of any shape passes through as an unknown key
    expect(ChangeMetadataSchema.safeParse(dim({ spend: -1 })).success).toBe(true);
  });

  it('accepts a dimension omitting the grading context (machine dimensions, pre-existing entries)', () => {
    expect(ChangeMetadataSchema.safeParse(dim({})).success).toBe(true);
  });
});

describe('ReviewProvenanceSchema graded_by (REQ-TYPES-053)', () => {
  const withProvenance = (rp: Record<string, unknown>) => ({
    ...base,
    review_provenance: { digest: 'abc', date: '2026-08-22', ...rp },
  });

  it.each(['fresh-subagent', 'in-session'])('accepts review_provenance.graded_by %s', (g) => {
    const r = ChangeMetadataSchema.safeParse(withProvenance({ graded_by: g }));
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.review_provenance?.graded_by).toBe(g);
  });

  it('accepts review_provenance without graded_by (backward-compatible)', () => {
    expect(ChangeMetadataSchema.safeParse(withProvenance({})).success).toBe(true);
  });

  it('rejects an invented review_provenance.graded_by', () => {
    expect(ChangeMetadataSchema.safeParse(withProvenance({ graded_by: 'nope' })).success).toBe(false);
  });
});

describe('TestProvenanceSchema (REQ-TYPES-066)', () => {
  const withProvenance = (over: Record<string, unknown>) => ({
    ...base,
    test_provenance: { command: 'pnpm test', exit_code: 0, digest: 'abc', date: '2026-07-28', ...over },
  });

  it('accepts a recorded run and keeps a non-zero exit code (a failing suite IS the fact)', () => {
    const r = ChangeMetadataSchema.safeParse(withProvenance({ exit_code: 1 }));
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.test_provenance?.exit_code).toBe(1);
  });

  it('accepts metadata without test_provenance (every pre-existing change stays valid)', () => {
    const r = ChangeMetadataSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.test_provenance).toBeUndefined();
  });

  it('rejects a non-integer exit code or a missing digest', () => {
    expect(ChangeMetadataSchema.safeParse(withProvenance({ exit_code: 1.5 })).success).toBe(false);
    const noDigest = { ...base, test_provenance: { command: 'pnpm test', exit_code: 0, date: '2026-07-28' } };
    expect(ChangeMetadataSchema.safeParse(noDigest).success).toBe(false);
  });
});

describe('DeltaSpecProvenanceSchema (REQ-TYPES-078)', () => {
  const withProvenance = (over: Record<string, unknown>) => ({
    ...base,
    delta_spec_provenance: { digest: 'abc', date: '2026-08-08', ...over },
  });

  it('accepts a recorded delta-spec baseline', () => {
    const r = ChangeMetadataSchema.safeParse(withProvenance({}));
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.delta_spec_provenance?.digest).toBe('abc');
  });

  it('accepts metadata without it (every pre-existing change stays valid)', () => {
    const r = ChangeMetadataSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.delta_spec_provenance).toBeUndefined();
  });

  it('rejects a missing digest — a baseline with no fingerprint proves nothing', () => {
    const noDigest = { ...base, delta_spec_provenance: { date: '2026-08-08' } };
    expect(ChangeMetadataSchema.safeParse(noDigest).success).toBe(false);
  });

  // Loose like its two siblings: a read must never strip an unmodeled key.
  it('keeps unmodeled keys on read', () => {
    const r = ChangeMetadataSchema.safeParse(withProvenance({ note: 'x' }));
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.delta_spec_provenance).toMatchObject({ note: 'x' });
  });
});

describe('ChangeMetadataSchema related_modules (bare module names, REQ-TYPES-064)', () => {
  // The index.md Module column is bold (`**types**`); a consumer that forwards the
  // cell verbatim writes an unresolvable module name that downstream module
  // derivation (archive Entry Gate) then looks up as a directory.
  it.each([
    ['markdown emphasis', '**types**'],
    ['single-asterisk emphasis', '*lib*'],
    ['backticks', '`services`'],
    ['leading whitespace', ' lib'],
    ['trailing whitespace', 'lib '],
    ['empty string', ''],
  ])('rejects related_modules with %s', (_label, value) => {
    const r = ChangeMetadataSchema.safeParse({ ...base, related_modules: [value] });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues.some((i) => i.path.join('.') === 'related_modules.0')).toBe(true);
    }
  });

  it.each(['types', 'lib', 'api-middleware', 'user_profile', 'Core.Domain'])(
    'accepts the bare module name %s',
    (value) => {
      const r = ChangeMetadataSchema.safeParse({ ...base, related_modules: [value] });
      expect(r.success).toBe(true);
      if (r.success) expect(r.data.related_modules).toEqual([value]);
    },
  );

  it('reports the offending index when only one entry is malformed', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      related_modules: ['types', '**lib**', 'services'],
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const paths = r.error.issues.map((i) => i.path.join('.'));
      expect(paths).toContain('related_modules.1');
      expect(paths).not.toContain('related_modules.0');
      expect(paths).not.toContain('related_modules.2');
    }
  });

  it('accepts metadata without related_modules (backward compatible)', () => {
    const r = ChangeMetadataSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.related_modules).toBeUndefined();
  });
});

describe('related_modules scope presence (REQ-TYPES-064)', () => {
  it.each([ChangeMetadataSchema, NewChangeMetadataSchema])('preserves absent, explicit empty and declared scope without adding fields', (schema) => {
    for (const scope of [{}, { related_modules: [] }, { related_modules: ['new-module'] }]) {
      const input = { ...base, ...scope };
      expect(schema.parse(input)).toEqual(input);
    }
  });

  it('keeps legacy unmodeled fields while preserving the scope declaration', () => {
    for (const scope of [{}, { related_modules: [] }, { related_modules: ['lib'] }]) {
      const input = { ...base, ...scope, legacy_note: { author: 'kept' } };
      expect(ChangeMetadataSchema.parse(input)).toEqual(input);
    }
  });
});

describe('unmodeled keys survive validation at every level (REQ-TYPES-064)', () => {
  it('keeps a top-level key the schema does not model', () => {
    const r = ChangeMetadataSchema.safeParse({ ...base, archived_at: '2026-07-06' });
    expect(r.success).toBe(true);
    if (r.success) expect((r.data as Record<string, unknown>).archived_at).toBe('2026-07-06');
  });

  it('keeps an unmodeled key inside a quality_log entry', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [
        { skill: 'prospec-verify', date: '2026-07-06', result: 'PASS', warnings: [], notes: 'kept' },
      ],
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect((r.data.quality_log?.[0] as Record<string, unknown>).notes).toBe('kept');
    }
  });

  it('keeps an unmodeled key inside review_provenance and a dimension', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      review_provenance: { digest: 'd', date: '2026-07-06', extra: 1 },
      quality_log: [
        {
          skill: 'prospec-verify',
          date: '2026-07-06',
          result: 'PASS',
          warnings: [],
          dimensions: [{ name: 'tests', result: 'PASS', note: 'kept' }],
        },
      ],
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect((r.data.review_provenance as Record<string, unknown>).extra).toBe(1);
      const dim = r.data.quality_log?.[0]?.dimensions?.[0] as Record<string, unknown>;
      expect(dim.note).toBe('kept');
    }
  });

  it('still injects the warnings default — the one deliberate divergence (additive only)', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      quality_log: [{ skill: 'prospec-plan', date: '2026-07-06', result: 'PASS' }],
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.quality_log?.[0]?.warnings).toEqual([]);
  });

  it('keeps the strict build view free of an index signature (compile-time guard)', () => {
    // @ts-expect-error — NewChangeMetadata must still reject a typo'd key.
    const typo: NewChangeMetadata = { ...base, scal: 'quick' };
    // The loose read view intentionally accepts it, so the two views differ.
    const loose: ChangeMetadata = { ...base, scal: 'quick' };
    expect(typo.name).toBe(loose.name);
  });
});

describe('NewQualityLogEntrySchema (strict build view)', () => {
  it('keeps receipt and escalation builders typed while their read views retain extensions', () => {
    const entry: NewQualityLogEntry = {
      skill: 'prospec-escalation', date: 'today', result: 'PASS', warnings: [],
      accepted: {
        request_id: 'r1',
        // @ts-expect-error — receipt builders reject unknown literal fields.
        request_typo: 'r1',
      },
      escalation: {
        event_id: 'e1', station: 'prospec-plan', kind: 'resolve',
        // @ts-expect-error — event builders reject unknown literal fields.
        event_typo: 'e1',
      },
    };
    expect(NewQualityLogEntrySchema.parse(entry).accepted).toEqual({ request_id: 'r1' });
    expect(NewQualityLogEntrySchema.parse(entry).escalation).toEqual({ event_id: 'e1', station: 'prospec-plan', kind: 'resolve' });
    const read = QualityLogEntrySchema.parse(entry);
    expect(read.accepted).toHaveProperty('request_typo', 'r1');
    expect(read.escalation).toHaveProperty('event_typo', 'e1');
  });

  it('parses a station-built entry and injects the warnings default', () => {
    const r = NewQualityLogEntrySchema.safeParse({
      skill: 'prospec-review',
      date: '2026-07-30',
      result: 'PASS',
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.warnings).toEqual([]);
  });

  it('keeps the loose read view accepting unmodeled keys the strict type rejects', () => {
    const withExtra = {
      skill: 'prospec-verify',
      date: '2026-07-30',
      result: 'PASS',
      warnings: [],
      legacy_field: 'kept',
    };
    const loose = QualityLogEntrySchema.safeParse(withExtra);
    expect(loose.success).toBe(true);
    if (loose.success) expect((loose.data as Record<string, unknown>).legacy_field).toBe('kept');
    // @ts-expect-error — NewQualityLogEntry must still reject a typo'd key.
    const typo: NewQualityLogEntry = { ...withExtra };
    expect(typo.skill).toBe('prospec-verify');
  });

  it('rejects a grade in result — the gate three-state is not the grade slot', () => {
    const r = NewQualityLogEntrySchema.safeParse({
      skill: 'prospec-verify',
      date: '2026-07-30',
      result: 'A',
    });
    expect(r.success).toBe(false);
  });
});

describe('versioned input evidence', () => {
  it('validates attempt fields rather than accepting an opaque unknown object', () => {
    expect(ChangeMetadataSchema.safeParse({ ...base, test_attempt: { id: 'a', outcome: 'invented' } }).success).toBe(false);
    expect(ChangeMetadataSchema.safeParse({ ...base, test_attempt: { id: 'a', outcome: 'timeout', exit_code: null } }).success).toBe(false);
  });

  it('keeps honest attempts without an exit and preserves future fields', () => {
    const attempt = { id: 'a', outcome: 'running', date: '2026-09-05', future: true };
    expect(ChangeMetadataSchema.parse({ ...base, test_attempt: attempt }).test_attempt).toEqual(attempt);
  });

  it('validates optional fingerprint fields while reading legacy records', () => {
    const record = { digest: 'd', date: '2026-09-05' };
    expect(ChangeMetadataSchema.safeParse({ ...base, review_provenance: record }).success).toBe(true);
    expect(ChangeMetadataSchema.safeParse({ ...base, review_provenance: { ...record, fingerprint_version: 2 } }).success).toBe(false);
    expect(ChangeMetadataSchema.parse({ ...base, review_provenance: { ...record, fingerprint_version: 'future', scope: 'future' } }).review_provenance?.scope).toBe('future');
  });
});

describe('AcceptanceBaselineSchema & AcceptanceRevision (REQ-TYPES-103)', () => {
  const validScenario = {
    id: 'US-1.1',
    story_id: 'US-1',
    text: 'WHEN something happens THEN something occurs',
    source: 'proposal.md:25',
  };

  const validRevision1 = {
    revision: 1,
    digest: computeAcceptanceDigest([validScenario]),
    captured_at: '2026-09-20T10:00:00Z',
    captured_status: 'story' as const,
    origin: 'story' as const,
    reason: 'initial frozen baseline',
    scenarios: [validScenario],
  };

  const validRevision2 = {
    revision: 2,
    digest: computeAcceptanceDigest([validScenario]),
    previous_digest: computeAcceptanceDigest([validScenario]),
    captured_at: '2026-09-20T11:00:00Z',
    captured_status: 'implemented' as const,
    origin: 'late-capture' as const,
    reason: 'amendment with updated scenarios',
    scenarios: [validScenario],
  };

  it('accepts a legacy plan-stage revision recorded as late-capture', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      acceptance: {
        version: 1,
        current_revision: 2,
        revisions: [validRevision1, { ...validRevision2, captured_status: 'plan', origin: 'late-capture' }],
      },
    });
    expect(r.success).toBe(true);
  });

  it('accepts metadata without acceptance (backward-compatible legacy)', () => {
    const r = ChangeMetadataSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.acceptance).toBeUndefined();
  });

  it.each(['not-a-digest', '0'.repeat(64)])('R277-3 rejects an invalid or mismatched scenario digest: %s', (digest) => {
    expect(ChangeMetadataSchema.safeParse({
      ...base,
      acceptance: { version: 1, current_revision: 1, revisions: [{ ...validRevision1, digest }] },
    }).success).toBe(false);
  });

  it('accepts new pending scaffold with empty revisions', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      acceptance: {
        version: 1,
        revisions: [],
      },
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.acceptance?.version).toBe(1);
      expect(r.data.acceptance?.revisions).toEqual([]);
      expect(r.data.acceptance?.current_revision).toBeUndefined();
    }
  });

  it('accepts valid baseline with revision chain and matching current_revision', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      acceptance: {
        version: 1,
        current_revision: 2,
        revisions: [validRevision1, validRevision2],
      },
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.acceptance?.current_revision).toBe(2);
      expect(r.data.acceptance?.revisions).toHaveLength(2);
    }
  });

  it('rejects revision where captured_status is story but origin is late-capture', () => {
    const badRev = { ...validRevision1, origin: 'late-capture' };
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      acceptance: {
        version: 1,
        current_revision: 1,
        revisions: [badRev],
      },
    });
    expect(r.success).toBe(false);
  });

  it('rejects revision where captured_status is implemented but origin is story', () => {
    const badRev = { ...validRevision2, origin: 'story' };
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      acceptance: {
        version: 1,
        current_revision: 2,
        revisions: [validRevision1, badRev],
      },
    });
    expect(r.success).toBe(false);
  });

  it('rejects duplicate scenario ids in the same revision', () => {
    const badRev = {
      ...validRevision1,
      scenarios: [validScenario, { ...validScenario, text: 'duplicate id' }],
    };
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      acceptance: {
        version: 1,
        current_revision: 1,
        revisions: [badRev],
      },
    });
    expect(r.success).toBe(false);
  });

  it('rejects current_revision set when revisions array is empty', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      acceptance: {
        version: 1,
        current_revision: 1,
        revisions: [],
      },
    });
    expect(r.success).toBe(false);
  });

  it('rejects current_revision pointing to a non-existent revision', () => {
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      acceptance: {
        version: 1,
        current_revision: 99,
        revisions: [validRevision1],
      },
    });
    expect(r.success).toBe(false);
  });

  it('rejects invalid revision chain: first revision with previous_digest', () => {
    const badRev1 = { ...validRevision1, previous_digest: 'some-digest' };
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      acceptance: {
        version: 1,
        current_revision: 1,
        revisions: [badRev1],
      },
    });
    expect(r.success).toBe(false);
  });

  it('rejects invalid revision chain: mismatched previous_digest on revision 2', () => {
    const badRev2 = { ...validRevision2, previous_digest: 'wrong-digest' };
    const r = ChangeMetadataSchema.safeParse({
      ...base,
      acceptance: {
        version: 1,
        current_revision: 2,
        revisions: [validRevision1, badRev2],
      },
    });
    expect(r.success).toBe(false);
  });

  it('accepts lightweight verify identity fields in quality_log and dimension', () => {
    const entry = {
      ...base,
      quality_log: [
        {
          skill: 'prospec-verify',
          date: '2026-09-20',
          result: 'PASS',
          warnings: [],
          grade: 'A',
          context_id: 'ctx-123',
          baseline_revision: 1,
          coverage_summary: '18/18',
          dimensions: [
            {
              name: 'delta-spec-compliance',
              result: 'PASS',
              context_id: 'ctx-123',
              baseline_revision: 1,
            },
          ],
        },
      ],
    };
    const r = ChangeMetadataSchema.safeParse(entry);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.quality_log?.[0]?.context_id).toBe('ctx-123');
      expect(r.data.quality_log?.[0]?.baseline_revision).toBe(1);
      expect(r.data.quality_log?.[0]?.coverage_summary).toBe('18/18');
    }
  });
});

describe('quality_log signoff_option stamp (REQ-TYPES-022)', () => {
  const base = { skill: 'prospec-plan', date: '2026-09-24', result: 'PASS' as const, warnings: [] };

  it('is optional and limited to the plan decision options plus the plan-version sign-off', () => {
    expect(NewQualityLogEntrySchema.safeParse(base).success).toBe(true);
    for (const option of ['option-a', 'option-b', 'option-c', 'hybrid', 'plan']) {
      expect(NewQualityLogEntrySchema.safeParse({ ...base, signoff_option: option }).success, option).toBe(true);
    }
    expect(NewQualityLogEntrySchema.safeParse({ ...base, signoff_option: 'option-d' }).success).toBe(false);
  });

  it('keeps `plan` out of the audited decision vocabulary', () => {
    expect(NewQualityLogEntrySchema.safeParse({ ...base, audited_option: 'plan' }).success).toBe(false);
  });

  it('accepts the plan-version digest stamps as optional strings', () => {
    const digest = 'a'.repeat(64);
    expect(NewQualityLogEntrySchema.safeParse({ ...base, signoff_option: 'plan', signoff_plan_digest: digest }).success).toBe(true);
    expect(NewQualityLogEntrySchema.safeParse({ ...base, verifier_verdict: 'PASS', audited_plan_digest: digest }).success).toBe(true);
    expect(NewQualityLogEntrySchema.safeParse({ ...base, signoff_plan_digest: 42 }).success).toBe(false);
  });
});



describe('test policy evidence contracts', () => {
  const test_policy = { version: 1, excluded_path: 'docs/ai-knowledge' };
  const attempt = {
    id: 'run-1', outcome: 'passed', fingerprint_version: 'test-inputs-v1',
    scope: 'repository-inputs-without-knowledge-v1', test_policy,
  };

  it('writes only a closed change policy while preserving old and unknown records', () => {
    const scope_digest = 'a'.repeat(64);
    const policy = { version: 2, scope_digest };
    const trace = { scope_digest, scope: 'change-inputs-v1', fingerprint_version: 'change-test-v1', test_policy: policy };
    const run = { ...attempt, ...trace };
    const result = { ...trace, command: 'test', exit_code: 0, digest: 'abc', date: 'today' };
    expect(NewTestAttemptSchema.parse(run)).toEqual(run);
    expect(NewTestProvenanceSchema.parse(result)).toEqual(result);
    for (const invalid of [{ ...policy, extra: true }, { version: 2, scope_digest: 'abc' }, { ...policy, version: 3 }]) {
      expect(TestPolicySchema.safeParse(invalid).success).toBe(false);
      expect(TestAttemptSchema.parse({ ...run, test_policy: invalid }).test_policy).toEqual(invalid);
    }
  });

  it('retains explicit identity on newly built attempts', () => {
    expect(NewTestAttemptSchema.parse(attempt)).toEqual(attempt);
  });

  it.each(['', '.', '..', '/docs', 'docs/../knowledge', 'docs//knowledge', 'docs/', 'docs/./knowledge', 'docs\\knowledge'])('rejects nonnormalized descriptor path %j', (excluded_path) => {
    expect(TestPolicySchema.safeParse({ version: 1, excluded_path }).success).toBe(false);
  });

  it('requires a recognized descriptor for new attempts', () => {
    expect(TestPolicySchema.parse(test_policy)).toEqual(test_policy);
    expect(NewTestAttemptSchema.safeParse({ ...attempt, test_policy: { version: 2 } }).success).toBe(false);
    expect(NewTestAttemptSchema.safeParse({ ...attempt, test_policy: {} }).success).toBe(false);
    const provenance = { command: 'test', exit_code: 0, digest: 'abc', date: 'today', test_policy };
    expect(NewTestProvenanceSchema.parse(provenance)).toEqual(provenance);
    expect(NewTestProvenanceSchema.safeParse({ ...provenance, test_policy: { version: 2 } }).success).toBe(false);
  });

  it('keeps missing and unknown policy readable without upgrading it', () => {
    expect(TestAttemptSchema.parse({ id: 'old', outcome: 'passed' })).not.toHaveProperty('test_policy');
    for (const policy of [{ version: 2, future: true }, null, 'unknown']) {
      expect(TestAttemptSchema.parse({ ...attempt, test_policy: policy }).test_policy).toEqual(policy);
      expect(TestProvenanceSchema.parse({ command: 'test', exit_code: 0, digest: 'abc', date: 'today', test_policy: policy }).test_policy).toEqual(policy);
    }
  });
});

it('isolates unsupported merge proofs from ordinary evidence', () => {
  const oid = 'a'.repeat(40);
  const proof = { version: 1, head: oid, tip: oid, ancestor: oid, paths: ['gone'], binding: 'f'.repeat(64) };
  const record = { digest: 'hash', command: 'test', exit_code: 0, date: 'today' };
  expect(MergeProofSchema.parse(proof)).toEqual(proof);
  for (const invalid of [{ version: 2 }, { head: 'abc' }, { paths: [] }, { binding: '' }]) {
    const value = { ...record, merge_proof: { ...proof, ...invalid } };
    expect(TestProvenanceSchema.safeParse(value).success).toBe(true);
    expect(NewTestProvenanceSchema.safeParse(value).success).toBe(false);
  }
});
