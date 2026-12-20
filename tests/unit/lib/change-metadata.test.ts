import { describe, it, expect, vi, beforeEach } from 'vitest';
import { vol } from 'memfs';
import {
  assertValidChangeMetadata,
  readChangeMetadata,
  captureChangeMetadata,
  writeChangeMetadataDoc,
  writeChangeMetadataObject,
  appendQualityLogEntry,
  buildOrderedQualityLogEntry,
  upsertReviewRoundEntry,
  normalizeIssueRef,
  verifierGateResultOf,
  latestVerifierResult,
  latestFreshPlanSignoff,
  hasPlanSignoffAfterVerifier,
  planChangedSinceVerifier,
  planVersionDigest,
  capturePlanVersion,
  isPlanSignoffEntry,
  isReviewCloseEntry,
  isReviewRoundCountsEntry,
} from '../../../src/lib/change-metadata.js';
import { MetadataValidationError, PrerequisiteError, YamlParseError } from '../../../src/types/errors.js';
import { verifierConfirmation, planningFlawsStreak, reduceEscalationHistory } from '../../../src/lib/escalation.js';

vi.mock('node:fs', async () => {
  const memfs = await import('memfs');
  return { ...memfs.fs, default: memfs.fs };
});

beforeEach(() => {
  vol.reset();
});

const PATH = '/repo/.prospec/changes/add-widget/metadata.yaml';

const VALID = `name: add-widget
created_at: 2026-07-13T09:51:00.000Z
status: plan
scale: standard
related_modules:
  - lib
description: adds a widget
`;
it('binds the parsed metadata to the bytes checked before publishing', () => {
  expect(() => captureChangeMetadata(PATH, 'add-widget')).toThrow(PrerequisiteError);
  vol.fromJSON({ [PATH]: VALID });
  const { metadata, doc, recheck } = captureChangeMetadata(PATH, 'add-widget');
  expect(metadata.name).toBe('add-widget');
  expect(recheck()).toBe(true);
  doc.set('description', 'Pending edit');
  expect(recheck()).toBe(true);
  vol.appendFileSync(PATH, '# Concurrent edit\n');
  expect(recheck()).toBe(false);
});

describe('plan confirmation provenance', () => {
  it('uses the accepted archive delta for the decision and checks the live copy separately', () => {
    vol.fromJSON({ '/change/plan.md': 'plan', '/change/delta-spec.md': 'changed' });
    const version = capturePlanVersion('/change', { 'delta-spec.md': Buffer.from('accepted') });
    expect(version.digest).toBe(planVersionDigest('plan', 'accepted'));
    expect(version.recheck()).toBe(false);
  });
  const base = {
    skill: 'prospec-plan', date: '2026-12-12', result: 'WARN', warnings: [],
    verifier_verdict: 'WARN', verifier_kind: 'full', audited_plan_digest: 'base',
    attempt_id: 'a', accepted: { request_id: 'a' },
  } as const;
  const row = { ...base, warnings: [] };

  it('serializes kind after digest and preserves a legacy entry without kind', () => {
    vol.fromJSON({ [PATH]: VALID + 'quality_log: [{skill: prospec-plan, date: 2026-12-12, result: PASS, warnings: [], verifier_verdict: PASS}]\n' });
    const { doc, metadata } = readChangeMetadata(PATH, 'add-widget');
    expect(metadata.quality_log?.[0]).not.toHaveProperty('verifier_kind');
    appendQualityLogEntry(doc, row);
    expect(doc.toString()).toMatch(/audited_plan_digest: base,?\s+verifier_kind: full/);
  });

  it('counts accepted same-station confirmations since the latest full audit only', () => {
    const full = { ...row, mandatory: ['first'] };
    const confirmed = { ...row, verifier_kind: 'confirmation' as const, mandatory: ['new'],
      attempt_id: 'b', accepted: { request_id: 'b' } };
    const log = [full, confirmed, { ...confirmed, skill: 'prospec-tasks' }, { ...row, verifier_verdict: undefined }];
    expect(verifierConfirmation(log, 'prospec-plan', 1))
      .toEqual({ count: 1, limit: 1, halted: true, mandatory: ['new'], attemptId: 'b' });
    expect(verifierConfirmation(log, 'prospec-plan', 2)?.halted).toBe(false);
    expect(verifierConfirmation([...log, full], 'prospec-plan', 1)?.count).toBe(0);
    for (const last of [
      { ...confirmed, verifier_verdict: 'FLAWS' as const }, { ...row, verifier_kind: undefined }, row,
    ]) expect(verifierConfirmation([...log, last], 'prospec-plan', 1)).toBeUndefined();
  });

  it('persists distinct report and decision fields', () => {
    const verifier_resolution = { attempt_id: 'prior', reason: 'fix all' };
    const entry = { ...row, mandatory: ['new'], verifier_resolution };
    expect(buildOrderedQualityLogEntry(entry)).toEqual(entry);
  });
});

describe('metadata preservation through existing writers', () => {
  it('round trips verify advisories separately without adding them to old entries', () => {
    vol.fromJSON({ [PATH]: VALID });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    const entry = { skill: 'prospec-verify', date: '2026-12-19', result: 'PASS' as const, warnings: ['P7'] };
    appendQualityLogEntry(doc, entry);
    const current = { ...entry, advisories: ['late-capture', 'unrelated module'] };
    appendQualityLogEntry(doc, current);
    vol.writeFileSync(PATH, doc.toString());
    expect(readChangeMetadata(PATH, 'add-widget').metadata.quality_log).toEqual([entry, current]);
  });

  const nested = (extra = '') => VALID + [
    'custom_root: { untouched: true }',
    'quality_log:',
    '  - skill: prospec-review',
    '    date: old',
    '    result: WARN',
    '    warnings: []',
    '    round: 1',
    '    grade: B',
    '    dimensions: [{ name: tasks, result: WARN }]',
    '    extension: &extra { untouched: true } # operator note',
    '    shared: *extra',
    extra,
    '  - skill: prospec-escalation',
    '    date: old',
    '    result: WARN',
    '    escalation: { event_id: e1, station: prospec-review, kind: resolve, extension: { untouched: true } }',
    '    accepted: { request_id: r1, extension: { untouched: true } }',
  ].filter(Boolean).join('\n') + '\n';

  it.each(['{ owner: ops }', '[ legacy ]'])('preserves review extensions named advisories (%s)', async value => {
    seed(nested(`    advisories: ${value} # keep`));
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    upsertReviewRoundEntry(doc, { skill: 'prospec-review', date: 'new', result: 'PASS', warnings: [], round: 1 });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    expect(vol.readFileSync(PATH, 'utf8')).toContain(`advisories: ${value} # keep`);
  });

  it('updates modeled round fields without dropping unknown YAML nodes or reviving omitted owned fields', async () => {
    seed(nested());
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    const original = doc.toJS();
    upsertReviewRoundEntry(doc, {
      skill: 'prospec-review', date: 'new', result: 'PASS', warnings: [], round: 1,
      criticals_found: 0, criticals_fixed: 0, majors: 0,
    });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const reread = readChangeMetadata(PATH, 'add-widget');
    expect(reread.doc.toJS().quality_log[1]).toEqual(original.quality_log[1]);
    expect(reread.metadata.quality_log?.[0]).toMatchObject({
      date: 'new', result: 'PASS', round: 1, extension: { untouched: true }, shared: { untouched: true },
    });
    expect(reread.doc.toJS().quality_log[0]).not.toHaveProperty('grade');
    expect(reread.doc.toJS().quality_log[0]).not.toHaveProperty('dimensions');
    expect(vol.readFileSync(PATH, 'utf8')).toContain('# operator note');
    expect(reread.metadata.custom_root).toEqual({ untouched: true });
    const beforeReplay = vol.readFileSync(PATH, 'utf8');
    upsertReviewRoundEntry(reread.doc, {
      skill: 'prospec-review', date: 'new', result: 'PASS', warnings: [], round: 1,
      criticals_found: 0, criticals_fixed: 0, majors: 0,
    });
    await writeChangeMetadataDoc(PATH, reread.doc, 'add-widget');
    expect(vol.readFileSync(PATH, 'utf8')).toBe(beforeReplay);
  });

  it('keeps nested parsed values through object write independently from Document append', async () => {
    seed(nested());
    const { metadata } = readChangeMetadata(PATH, 'add-widget');
    await writeChangeMetadataObject(PATH, metadata);
    const read = readChangeMetadata(PATH, 'add-widget');
    expect(read.metadata.quality_log?.[1]?.escalation).toMatchObject({ extension: { untouched: true } });
    expect(read.metadata.quality_log?.[1]?.accepted).toMatchObject({ extension: { untouched: true } });
    const before = read.doc.toJS().quality_log;
    appendQualityLogEntry(read.doc, { skill: 'prospec-plan', date: 'new', result: 'PASS', warnings: [] });
    await writeChangeMetadataDoc(PATH, read.doc, 'add-widget');
    expect(readChangeMetadata(PATH, 'add-widget').doc.toJS().quality_log.slice(0, 2)).toEqual(before);
  });

  it.each([
    ['reused scalar anchor', 'earlier: &g A\n', 'grade: &g B', 'extension: *g', ''],
    ['removed scalar anchor', '', 'grade: &g B', 'extension: *g', ''],
    ['nested owned anchor', 'earlier: &g A\n', 'dimensions: [{ name: &g B, result: WARN }]', 'extension: *g', ''],
    ['owned key anchor', 'earlier: &g A\n', '&g grade: B', 'extension: *g', ''],
    ['later entry alias', 'earlier: &g A\n', 'grade: &g B', '', 'later_extension: *g\n'],
  ])('refuses an upsert that would orphan a retained alias: %s', async (_name, earlier, field, extension, later) => {
    const original = VALID + earlier + `quality_log:\n  - skill: prospec-review\n    date: old\n    result: WARN\n    round: 1\n    ${field}\n` +
      (extension ? `    ${extension}\n` : '') + later;
    seed(original);
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    const before = doc.toString();
    await expect((async () => {
      upsertReviewRoundEntry(doc, { skill: 'prospec-review', date: 'new', result: 'PASS', warnings: [], round: 1 });
      await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    })()).rejects.toThrow(/alias/i);
    expect(vol.readFileSync(PATH, 'utf8')).toBe(original);
    expect(doc.toString()).toBe(before);
  });

  it.each([
    ['rebinds to an earlier reused anchor', 'earlier_note: &rp keep-me\n'],
    ['dangles', ''],
  ])('refuses a whole-subtree replacement whose retained alias %s', async (_name, earlier) => {
    const original = VALID + earlier + 'review_provenance: &rp {digest: old, date: d}\nnote: *rp\n';
    seed(original);
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    doc.set('review_provenance', doc.createNode({ digest: 'new', date: 'd2' }));
    await expect(writeChangeMetadataDoc(PATH, doc, 'add-widget')).rejects.toThrow(PrerequisiteError);
    expect(vol.readFileSync(PATH, 'utf8')).toBe(original);
  });

  it.each([
    'grade: &g B',
    'warnings: [&g B, *g]',
  ])('allows replacement when every reference to the owned anchor is removed: %s', async (field) => {
    seed(VALID + `quality_log:\n  - skill: prospec-review\n    date: old\n    result: WARN\n    round: 1\n    ${field}\n    extension: retained\n`);
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    upsertReviewRoundEntry(doc, { skill: 'prospec-review', date: 'new', result: 'PASS', warnings: [], round: 1 });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    expect(readChangeMetadata(PATH, 'add-widget').metadata.quality_log?.[0]).toMatchObject({ result: 'PASS', extension: 'retained' });
  });

  it('refuses a reserved property before publication and retains the original bytes', async () => {
    seed(nested());
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    const original = vol.readFileSync(PATH, 'utf8');
    doc.setIn(['quality_log', 0, '__proto__'], { untouched: true });
    await expect(writeChangeMetadataDoc(PATH, doc, 'add-widget')).rejects.toThrow('quality_log.0.__proto__');
    expect(vol.readFileSync(PATH, 'utf8')).toBe(original);
  });
});

function seed(content: string): void {
  vol.fromJSON({ [PATH]: content });
}

describe('assertValidChangeMetadata', () => {
  it('returns the parsed metadata when the value satisfies the schema', () => {
    const meta = assertValidChangeMetadata(
      { name: 'add-widget', created_at: '2026-07-13T09:51:00.000Z', status: 'plan' },
      'add-widget',
    );
    expect(meta.status).toBe('plan');
  });

  it('names both the change and the offending field path on a bad status', () => {
    let caught: unknown;
    try {
      assertValidChangeMetadata({ name: 'a', created_at: 'b', status: 'shipped' }, 'add-widget');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(MetadataValidationError);
    const message = (caught as MetadataValidationError).message;
    expect(message).toContain('add-widget');
    expect(message).toContain('status');
  });

  it('names the indexed field path on a malformed quality_log entry', () => {
    const bad = {
      name: 'a',
      created_at: 'b',
      status: 'plan',
      quality_log: [{ skill: 'prospec-verify', date: '2026-07-13', result: 'GREAT', warnings: [] }],
    };
    expect(() => assertValidChangeMetadata(bad, 'add-widget')).toThrow(MetadataValidationError);
    try {
      assertValidChangeMetadata(bad, 'add-widget');
    } catch (err) {
      expect((err as Error).message).toContain('quality_log.0.result');
    }
  });

  it('names the nested field path on an incomplete review_provenance', () => {
    const bad = {
      name: 'a',
      created_at: 'b',
      status: 'plan',
      review_provenance: { date: '2026-07-13' },
    };
    try {
      assertValidChangeMetadata(bad, 'add-widget');
      expect.unreachable('expected MetadataValidationError');
    } catch (err) {
      expect((err as Error).message).toContain('review_provenance.digest');
    }
  });
});

describe('readChangeMetadata', () => {
  it('returns both the validated metadata and the Document for lossless write-back', () => {
    seed(VALID);
    const { metadata, doc } = readChangeMetadata(PATH, 'add-widget');
    expect(metadata.name).toBe('add-widget');
    expect(metadata.related_modules).toEqual(['lib']);
    expect(doc.toString()).toBe(VALID);
  });

  it('throws MetadataValidationError naming the field when the schema is violated', () => {
    seed(VALID.replace('status: plan', 'status: shipped'));
    expect(() => readChangeMetadata(PATH, 'add-widget')).toThrow(MetadataValidationError);
  });

  it('does not swallow a YAML syntax error into a schema error (distinct failure layers)', () => {
    seed('name: [unclosed\n');
    expect(() => readChangeMetadata(PATH, 'add-widget')).toThrow(YamlParseError);
  });

  it('rejects a related_modules entry carrying markdown emphasis', () => {
    seed(VALID.replace('  - lib', '  - "**lib**"'));
    expect(() => readChangeMetadata(PATH, 'add-widget')).toThrow(MetadataValidationError);
  });

  it('accepts fields the schema does not define and preserves them on BOTH views', () => {
    seed(`${VALID}custom_field: kept\n`);
    const { metadata, doc } = readChangeMetadata(PATH, 'add-widget');
    expect(metadata.name).toBe('add-widget');
    expect(doc.toJS().custom_field).toBe('kept');
    // The parsed view must not diverge from the file: a caller doing
    // read → modify → writeChangeMetadataObject would otherwise drop this key.
    expect((metadata as Record<string, unknown>).custom_field).toBe('kept');
  });

  it('survives a read → modify → write round trip without dropping unmodeled keys', async () => {
    seed(`${VALID}archived_at: "2026-07-06"\n`);
    const { metadata } = readChangeMetadata(PATH, 'add-widget');
    metadata.status = 'verified';
    await writeChangeMetadataObject(PATH, metadata);

    const reread = readChangeMetadata(PATH, 'add-widget');
    expect(reread.metadata.status).toBe('verified');
    expect((reread.metadata as Record<string, unknown>).archived_at).toBe('2026-07-06');
  });
});

describe('writeChangeMetadataDoc (lossless path)', () => {
  it.each([
    'custom_modules: &modules [ lib ]\nrelated_modules: *modules\n',
    'custom_module: &module lib\nrelated_modules: [ *module ]\n',
  ])('preserves anchor-before-alias order, including nested aliases (F-265-7): %s', async (aliasFields) => {
    const original = 'name: add-widget\ncreated_at: today\nstatus: implemented\n# reusable module\n' + aliasFields;
    seed(original);
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    const before = doc.toJS();
    doc.set('test_attempt', { id: 'new-attempt', outcome: 'running' });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const raw = vol.readFileSync(PATH, 'utf8') as string;
    expect(raw.startsWith(original)).toBe(true);
    const { metadata } = readChangeMetadata(PATH, 'add-widget');
    expect(metadata).toMatchObject(before);
    expect(metadata.related_modules).toEqual(['lib']);
    expect(metadata.test_attempt?.outcome).toBe('running');
  });
  it('round-trips an unknown field and YAML comments byte-for-byte', async () => {
    const withExtras = `# top comment
name: add-widget
created_at: 2026-07-13T09:51:00.000Z
status: plan
# why this scale
scale: standard
related_modules:
  - lib
custom_field: kept
`;
    seed(withExtras);
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    expect(vol.readFileSync(PATH, 'utf-8')).toBe(withExtras);
  });

  it('persists an in-place status advance while keeping comments', async () => {
    const withComment = `name: add-widget
created_at: 2026-07-13T09:51:00.000Z
# advanced by the tasks station
status: plan
`;
    seed(withComment);
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    doc.set('status', 'tasks');
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const out = vol.readFileSync(PATH, 'utf-8') as string;
    expect(out).toContain('status: tasks');
    expect(out).toContain('# advanced by the tasks station');
  });

  it('refuses to write a Document that violates the schema and leaves the file untouched', async () => {
    seed(VALID);
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    doc.set('status', 'shipped');
    await expect(writeChangeMetadataDoc(PATH, doc, 'add-widget')).rejects.toThrow(
      MetadataValidationError,
    );
    expect(vol.readFileSync(PATH, 'utf-8')).toBe(VALID);
  });
});

// Shapes taken from metadata actually on disk under .prospec/archive/, so the
// enforced contract cannot reject records the skills legitimately produce.
// A retro-scan of 43 archived changes drove this set; see the change's plan.md.
describe('real-world metadata shapes must validate', () => {
  it('accepts a verify entry with grade, not-applicable dimension, and archived_at', () => {
    seed(`name: include-tests-in-typecheck
created_at: 2026-07-06T00:00:00.000Z
status: archived
scale: quick
archived_at: "2026-07-06"
quality_log:
  - skill: prospec-verify
    date: 2026-07-06
    result: PASS
    grade: S
    dimensions:
      - { name: task-completion, result: PASS }
      - { name: delta-spec-compliance, result: not-applicable }
    warnings: []
review_provenance:
  digest: f6734e43c2bbc6c36a49b0fa6c62d6bdabdb31e7f0a1481fe38774d217ef7a2a
  date: 2026-07-06
`);
    const { metadata, doc } = readChangeMetadata(PATH, 'include-tests-in-typecheck');
    expect(metadata.quality_log?.[0]?.grade).toBe('S');
    // archived_at is outside the schema and must survive the read untouched.
    expect(doc.toJS().archived_at).toBe('2026-07-06');
  });

  it('accepts a review entry carrying the structured critical/major counts', () => {
    seed(`name: add-widget
created_at: 2026-07-06T00:00:00.000Z
status: implemented
scale: standard
quality_log:
  - skill: prospec-review
    date: 2026-07-06
    result: WARN
    warnings:
      - one unresolved major
    criticals_found: 2
    criticals_fixed: 2
    majors: 1
`);
    const { metadata } = readChangeMetadata(PATH, 'add-widget');
    expect(metadata.quality_log?.[0]?.criticals_fixed).toBe(2);
  });

  it('rejects the two malformed shapes found in historical records', () => {
    // A grade written into the gate `result` (metadata-format: "result: A is malformed").
    seed(`name: c
created_at: 2026-07-04T00:00:00.000Z
status: archived
quality_log:
  - { skill: prospec-verify, date: 2026-07-04, result: A, warnings: [] }
`);
    expect(() => readChangeMetadata(PATH, 'c')).toThrow(MetadataValidationError);

    // `warnings` as a bare string instead of a one-entry array.
    seed(`name: c
created_at: 2026-07-04T00:00:00.000Z
status: archived
quality_log:
  - { skill: prospec-plan, date: 2026-07-04, result: WARN, warnings: "just one" }
`);
    expect(() => readChangeMetadata(PATH, 'c')).toThrow(MetadataValidationError);
  });
});

describe('writeChangeMetadataObject (fresh-create path)', () => {
  it('serializes a valid metadata object', async () => {
    await writeChangeMetadataObject(PATH, {
      name: 'add-widget',
      created_at: '2026-07-13T09:51:00.000Z',
      status: 'story',
      related_modules: ['lib', 'types'],
    });
    const out = vol.readFileSync(PATH, 'utf-8') as string;
    expect(out).toContain('name: add-widget');
    expect(out).toContain('  - lib');
  });

  it('refuses a related_modules entry carrying markdown emphasis and writes nothing', async () => {
    await expect(
      writeChangeMetadataObject(PATH, {
        name: 'add-widget',
        created_at: '2026-07-13T09:51:00.000Z',
        status: 'story',
        related_modules: ['**types**'],
      }),
    ).rejects.toThrow(MetadataValidationError);
    expect(vol.existsSync(PATH)).toBe(false);
  });
});

describe('appendQualityLogEntry', () => {
  const WITH_COMMENT = `name: add-widget
created_at: 2026-07-13T09:51:00.000Z
status: implemented
# hand-written note that must survive
scale: standard
`;

  it('creates quality_log when absent, in canonical key order with the warnings default', async () => {
    vol.fromJSON({ [PATH]: WITH_COMMENT });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    appendQualityLogEntry(doc, { skill: 'prospec-review', date: '2026-07-30', result: 'PASS', warnings: [] });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const written = vol.readFileSync(PATH, 'utf-8') as string;
    expect(written).toContain('# hand-written note that must survive');
    expect(written).toMatch(/quality_log:\n {2}- skill: prospec-review\n {4}date: 2026-07-30\n {4}result: PASS\n {4}warnings: \[\]/);
  });

  it('appends to an existing quality_log without disturbing prior entries', async () => {
    vol.fromJSON({
      [PATH]: `${WITH_COMMENT}quality_log:
  - skill: prospec-ff
    date: 2026-07-29
    result: WARN
    warnings:
      - earlier warning
`,
    });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    appendQualityLogEntry(doc, {
      skill: 'prospec-verify',
      date: '2026-07-30',
      result: 'PASS',
      warnings: [],
      grade: 'A',
      dimensions: [{ name: 'tests', result: 'PASS', adjudicator: 'machine' }],
    });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const written = vol.readFileSync(PATH, 'utf-8') as string;
    expect(written).toContain('- earlier warning');
    expect(written).toMatch(/grade: A\n {4}dimensions:\n {6}- name: tests\n {8}result: PASS\n {8}adjudicator: machine/);
  });

  it('serializes user text as data — YAML-special characters cannot break the file', async () => {
    vol.fromJSON({ [PATH]: WITH_COMMENT });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    appendQualityLogEntry(doc, {
      skill: 'prospec-review',
      date: '2026-07-30',
      result: 'WARN',
      warnings: ['tricky: [value] with #comment & "quotes"'],
    });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const reread = readChangeMetadata(PATH, 'add-widget');
    expect(reread.metadata.quality_log?.at(-1)?.warnings).toEqual([
      'tricky: [value] with #comment & "quotes"',
    ]);
  });

  it('rejects a malformed entry before it reaches the document', () => {
    vol.fromJSON({ [PATH]: WITH_COMMENT });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    expect(() =>
      appendQualityLogEntry(doc, {
        skill: 'prospec-verify',
        date: '2026-07-30',
        // @ts-expect-error — a grade in `result` is the canonical malformation.
        result: 'A',
        warnings: [],
      }),
    ).toThrow();
  });
});

describe('upsertReviewRoundEntry (REQ-LIB-081, REQ-TESTS-121)', () => {
  const WITH_COMMENT = `name: add-widget
created_at: 2026-07-13T09:51:00.000Z
status: implemented
# hand-written note that must survive
scale: standard
`;

  it('creates quality_log when absent, in canonical key order', async () => {
    vol.fromJSON({ [PATH]: WITH_COMMENT });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    upsertReviewRoundEntry(doc, {
      skill: 'prospec-review',
      date: '2026-09-19',
      result: 'PASS',
      warnings: [],
      round: 1,
      criticals_found: 0,
      criticals_fixed: 0,
      majors: 0,
    });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const written = vol.readFileSync(PATH, 'utf-8') as string;
    expect(written).toContain('# hand-written note that must survive');
    expect(written).toMatch(
      /quality_log:\n {2}- skill: prospec-review\n {4}date: 2026-09-19\n {4}result: PASS\n {4}warnings: \[\]\n {4}criticals_found: 0\n {4}criticals_fixed: 0\n {4}majors: 0\n {4}round: 1/,
    );
  });

  it('appends when quality_log exists but no entry matches round', async () => {
    vol.fromJSON({
      [PATH]: `${WITH_COMMENT}quality_log:
  - skill: prospec-plan
    date: 2026-07-29
    result: PASS
    warnings: []
`,
    });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    upsertReviewRoundEntry(doc, {
      skill: 'prospec-review',
      date: '2026-09-19',
      result: 'WARN',
      warnings: [],
      round: 1,
      criticals_found: 1,
      criticals_fixed: 0,
      majors: 2,
    });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const written = vol.readFileSync(PATH, 'utf-8') as string;
    expect(written).toContain('skill: prospec-plan');
    expect(written).toContain('round: 1');
    const reread = readChangeMetadata(PATH, 'add-widget');
    expect(reread.metadata.quality_log).toHaveLength(2);
    expect(reread.metadata.quality_log?.[1]?.round).toBe(1);
  });

  it('replaces matching prospec-review entry in place with same round', async () => {
    vol.fromJSON({
      [PATH]: `${WITH_COMMENT}quality_log:
  - skill: prospec-review
    date: 2026-09-19
    result: WARN
    warnings: []
    criticals_found: 2
    criticals_fixed: 0
    majors: 1
    round: 1
  - skill: prospec-review
    date: 2026-09-19
    result: WARN
    warnings: []
`,
    });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    upsertReviewRoundEntry(doc, {
      skill: 'prospec-review',
      date: '2026-09-19',
      result: 'PASS',
      warnings: [],
      round: 1,
      criticals_found: 2,
      criticals_fixed: 2,
      majors: 0,
    });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const reread = readChangeMetadata(PATH, 'add-widget');
    expect(reread.metadata.quality_log).toHaveLength(2);
    // Replaced in-place: first entry updated
    expect(reread.metadata.quality_log?.[0]?.criticals_fixed).toBe(2);
    expect(reread.metadata.quality_log?.[0]?.majors).toBe(0);
    expect(reread.metadata.quality_log?.[0]?.result).toBe('PASS');
    expect(reread.metadata.quality_log?.[0]?.round).toBe(1);
    // Second entry (round-less close entry) untouched
    expect(reread.metadata.quality_log?.[1]?.round).toBeUndefined();
  });

  it('never matches or overwrites round-less prospec-review entries', async () => {
    vol.fromJSON({
      [PATH]: `${WITH_COMMENT}quality_log:
  - skill: prospec-review
    date: 2026-09-19
    result: PASS
    warnings:
      - close entry
`,
    });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    upsertReviewRoundEntry(doc, {
      skill: 'prospec-review',
      date: '2026-09-19',
      result: 'PASS',
      warnings: [],
      round: 1,
      criticals_found: 0,
      criticals_fixed: 0,
      majors: 0,
    });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const reread = readChangeMetadata(PATH, 'add-widget');
    expect(reread.metadata.quality_log).toHaveLength(2);
    expect(reread.metadata.quality_log?.[0]?.round).toBeUndefined();
    expect(reread.metadata.quality_log?.[0]?.warnings).toEqual(['close entry']);
    expect(reread.metadata.quality_log?.[1]?.round).toBe(1);
  });

  it('is byte-idempotent on re-merge of the same round', async () => {
    vol.fromJSON({ [PATH]: WITH_COMMENT });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    const entry = {
      skill: 'prospec-review',
      date: '2026-09-19',
      result: 'PASS' as const,
      warnings: [],
      round: 2,
      criticals_found: 0,
      criticals_fixed: 0,
      majors: 0,
    };
    upsertReviewRoundEntry(doc, entry);
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const firstOutput = vol.readFileSync(PATH, 'utf-8') as string;

    // Run again with identical entry
    const { doc: doc2 } = readChangeMetadata(PATH, 'add-widget');
    upsertReviewRoundEntry(doc2, entry);
    await writeChangeMetadataDoc(PATH, doc2, 'add-widget');
    const secondOutput = vol.readFileSync(PATH, 'utf-8') as string;

    expect(secondOutput).toBe(firstOutput);
  });

  it('validates entry with NewQualityLogEntrySchema', () => {
    vol.fromJSON({ [PATH]: WITH_COMMENT });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    expect(() =>
      upsertReviewRoundEntry(doc, {
        skill: 'prospec-review',
        date: '2026-09-19',
        // @ts-expect-error invalid result
        result: 'UNKNOWN',
        round: 1,
      }),
    ).toThrow();
  });
});


describe('normalizeIssueRef (issue #131)', () => {
  it.each([
    ['#131', '#131'],
    ['https://github.com/benwu95/prospec/issues/131', 'https://github.com/benwu95/prospec/issues/131'],
    ['ABC-123', 'ABC-123'],
    ['  #131  ', '#131'],
  ])('keeps %j as %j — shape is never judged', (input, expected) => {
    expect(normalizeIssueRef(input)).toBe(expected);
  });

  // Blank is not a registration: `--issue "$REF"` with REF unset expands to it,
  // and `absent !== blank` is what metadata-format promises its readers.
  it.each(['', '   ', '\t', '\n'])('reads a blank value (%j) as unregistered', (blank) => {
    expect(normalizeIssueRef(blank)).toBeUndefined();
  });

  // The collapse is the structural defence: a second line renders a forged `##`
  // heading and a forged `- **Quality Grade**:` row inside the committed
  // `_archived-history/` summary.
  it.each([
    ['#131\n\n## Forged\n\n- **Quality Grade**: S', '#131 ## Forged - **Quality Grade**: S'],
    ['#131\r\n## Forged', '#131 ## Forged'],
    ['#131\r## Forged', '#131 ## Forged'],
    ['#131\t\textra', '#131 extra'],
  ])('collapses whitespace runs in %j', (input, expected) => {
    const out = normalizeIssueRef(input);
    expect(out).toBe(expected);
    expect(out).not.toMatch(/[\r\n]/);
  });

  // `archive.service` reads metadata leniently, so a non-string must read as
  // nothing registered rather than be stringified into the audit trail.
  it.each([[131], [null], [undefined], [{ ref: '#131' }], [['#131']], [true]])(
    'reads a non-string value (%j) as unregistered',
    (value) => {
      expect(normalizeIssueRef(value)).toBeUndefined();
    },
  );
});

it('orders evidence fields without losing attached comments or unknown fields', async () => {
  seed(VALID + 'issue: "#1"\nintroduced_by: old\ndelta_spec_provenance:\n  digest: d\n  date: today\n# attempt note\ntest_attempt:\n  id: x\n  outcome: running\ncustom: kept\n');
  const { doc } = readChangeMetadata(PATH, 'add-widget');
  doc.set('test_provenance', { digest: 'd', date: 'today', command: 'test', exit_code: 0 });
  doc.set('review_provenance', { digest: 'd', date: 'today' });
  await writeChangeMetadataDoc(PATH, doc, 'add-widget');
  const raw = vol.readFileSync(PATH, 'utf8') as string;
  const keys = Object.keys(readChangeMetadata(PATH, 'add-widget').doc.toJS());
  expect(keys.indexOf('review_provenance')).toBeLessThan(keys.indexOf('test_provenance'));
  expect(keys.indexOf('test_provenance')).toBeLessThan(keys.indexOf('test_attempt'));
  expect(keys.indexOf('test_attempt')).toBeLessThan(keys.indexOf('delta_spec_provenance'));
  expect(keys.indexOf('delta_spec_provenance')).toBeLessThan(keys.indexOf('issue'));
  // A legacy `introduced_by` has no canonical slot: it is kept verbatim as an
  // unknown key at the tail, in its authored order beside the other unknown keys.
  expect(keys.slice(-2)).toEqual(['introduced_by', 'custom']);
  expect(raw).toContain('introduced_by: old');
  expect(raw).toContain('# attempt note');
  expect(raw).toContain('custom: kept');
});

describe('plan verifier provenance and sign-off freshness (REQ-LIB-088)', () => {
  const verifier = (verdict: 'PASS' | 'WARN' | 'FLAWS') => ({
    skill: 'prospec-plan',
    date: '2026-09-24',
    result: verdict === 'FLAWS' ? 'FAIL' : verdict,
    warnings: [],
    verifier_verdict: verdict,
  });
  const signoff = (option: 'option-a' | 'option-b' | 'hybrid' | 'plan', digest?: string) => ({
    skill: 'prospec-plan',
    date: '2026-09-24',
    result: 'PASS',
    warnings: [],
    signoff_option: option,
    ...(digest === undefined ? {} : { signoff_plan_digest: digest }),
  });
  const exitGate = { skill: 'prospec-plan', date: '2026-09-24', result: 'PASS', warnings: [] };
  const breakGlass = { skill: 'prospec-plan', date: '2026-09-24', result: 'WARN', warnings: ['Manual override: false positive'] };

  it('verifierGateResultOf reads only a known stamp or a Break-Glass WARN', () => {
    expect(verifierGateResultOf(verifier('FLAWS'))).toBe('FAIL');
    expect(verifierGateResultOf(verifier('WARN'))).toBe('WARN');
    expect(verifierGateResultOf(breakGlass)).toBe('WARN');
    expect(verifierGateResultOf(exitGate)).toBeNull();
    expect(verifierGateResultOf(signoff('option-a'))).toBeNull();
    expect(verifierGateResultOf({ ...exitGate, verifier_verdict: 'MAYBE' })).toBeNull();
  });

  it('latestVerifierResult skips non-verifier entries, sign-offs included', () => {
    expect(latestVerifierResult(undefined, 'prospec-plan')).toBeNull();
    expect(latestVerifierResult([verifier('FLAWS'), verifier('PASS'), signoff('option-a'), exitGate], 'prospec-plan')).toBe('PASS');
    expect(latestVerifierResult([verifier('PASS')], 'prospec-tasks')).toBeNull();
  });

  it('counts a sign-off positioned after a PASS/WARN verifier result', () => {
    expect(latestFreshPlanSignoff([verifier('WARN'), signoff('option-a')])).toBe('option-a');
    expect(latestFreshPlanSignoff([breakGlass, exitGate, signoff('hybrid')])).toBe('hybrid');
    expect(hasPlanSignoffAfterVerifier([verifier('PASS'), signoff('option-b')])).toBe(true);
  });

  it('takes the latest sign-off when several follow the verifier', () => {
    expect(latestFreshPlanSignoff([verifier('PASS'), signoff('option-a'), signoff('option-b')])).toBe('option-b');
  });

  it('drops a sign-off a later verifier entry supersedes, or one no PASS/WARN precedes', () => {
    expect(latestFreshPlanSignoff([verifier('PASS'), signoff('option-a'), verifier('PASS')])).toBeNull();
    expect(latestFreshPlanSignoff([verifier('PASS'), signoff('option-a'), verifier('FLAWS')])).toBeNull();
    expect(latestFreshPlanSignoff([signoff('option-a')])).toBeNull();
    expect(latestFreshPlanSignoff([verifier('FLAWS'), signoff('option-a')])).toBeNull();
    expect(hasPlanSignoffAfterVerifier(undefined)).toBe(false);
  });

  // REQ-LIB-088: version binding and scale eligibility on top of the positional rule.
  it('binds a digest-stamped sign-off to the current plan version', () => {
    const v1 = planVersionDigest('plan v1', 'delta v1');
    const v2 = planVersionDigest('plan v2', 'delta v1');
    const log = [verifier('PASS'), signoff('plan', v1)];
    expect(latestFreshPlanSignoff(log, undefined, { scale: 'standard', digest: v1 })).toBe('plan');
    expect(latestFreshPlanSignoff(log, undefined, { scale: 'standard', digest: v2 })).toBeNull();
    expect(hasPlanSignoffAfterVerifier(log, undefined, { scale: 'standard', digest: v2 })).toBe(false);
    // without `current` the positional rule alone decides (the archive summary's reading)
    expect(latestFreshPlanSignoff(log)).toBe('plan');
  });

  it('judges a legacy sign-off without a digest by position alone', () => {
    const current = { scale: 'full' as const, digest: planVersionDigest('p', 'd') };
    expect(latestFreshPlanSignoff([verifier('PASS'), signoff('option-a')], undefined, current)).toBe('option-a');
  });

  it('never lets an unstamped sign-off pass once the verifier report it follows carries a plan version', () => {
    const digest = planVersionDigest('p', 'd');
    const stamped = { ...verifier('PASS'), audited_plan_digest: digest };
    expect(latestFreshPlanSignoff([stamped, signoff('plan')], undefined, { scale: 'standard', digest })).toBeNull();
    // a later Break-Glass override audited nothing, so the stamped report still decides
    expect(latestFreshPlanSignoff([stamped, breakGlass, signoff('plan')], undefined, { scale: 'standard', digest })).toBeNull();
    expect(latestFreshPlanSignoff([stamped, signoff('plan', digest)], undefined, { scale: 'standard', digest })).toBe('plan');
  });

  it('never lets a plan-version sign-off stand in for a full-scale option sign-off', () => {
    const digest = planVersionDigest('p', 'd');
    const log = [verifier('PASS'), signoff('plan', digest)];
    expect(latestFreshPlanSignoff(log, undefined, { scale: 'full', digest })).toBeNull();
    expect(latestFreshPlanSignoff([verifier('PASS'), signoff('option-a', digest)], undefined, { scale: 'standard', digest })).toBe('option-a');
  });

  it('planVersionDigest distinguishes plan from delta-spec bytes and an absent file from an empty one', () => {
    expect(planVersionDigest('a', 'b')).toBe(planVersionDigest('a', 'b'));
    expect(planVersionDigest('a', 'b')).not.toBe(planVersionDigest('b', 'a'));
    expect(planVersionDigest('', null)).not.toBe(planVersionDigest('', ''));
    expect(planVersionDigest('a', 'b')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('planChangedSinceVerifier compares the latest verifier report stamp with the current version', () => {
    const v1 = planVersionDigest('plan v1', 'd');
    const v2 = planVersionDigest('plan v2', 'd');
    const stamped = (digest: string) => ({ ...verifier('PASS'), audited_plan_digest: digest });
    expect(planChangedSinceVerifier([stamped(v1)], v1)).toBe(false);
    expect(planChangedSinceVerifier([stamped(v1)], v2)).toBe(true);
    expect(planChangedSinceVerifier([stamped(v1), stamped(v2)], v2)).toBe(false);
    // a report recorded before the stamp existed, or none at all, proves no change
    expect(planChangedSinceVerifier([verifier('PASS')], v2)).toBe(false);
    expect(planChangedSinceVerifier(undefined, v2)).toBe(false);
    // a later Break-Glass override audited nothing, so the stamped report still decides
    expect(planChangedSinceVerifier([stamped(v1), breakGlass], v2)).toBe(true);
  });

  it('isPlanSignoffEntry recognizes only a stamped prospec-plan entry', () => {
    expect(isPlanSignoffEntry(signoff('option-a'))).toBe(true);
    expect(isPlanSignoffEntry(exitGate)).toBe(false);
    expect(isPlanSignoffEntry({ skill: 'prospec-tasks', signoff_option: 'option-a' })).toBe(false);
  });

  it('appendQualityLogEntry serializes both plan-digest stamps after their option stamps', async () => {
    vol.fromJSON({ [PATH]: VALID });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    appendQualityLogEntry(doc, { skill: 'prospec-plan', date: '2026-09-24', result: 'PASS', warnings: [], audited_plan_digest: 'aa', verifier_verdict: 'PASS', audited_option: 'option-a' });
    appendQualityLogEntry(doc, { skill: 'prospec-plan', date: '2026-09-24', result: 'PASS', warnings: [], signoff_plan_digest: 'bb', signoff_option: 'plan' });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const written = vol.readFileSync(PATH, 'utf-8') as string;
    expect(written).toMatch(/ {4}verifier_verdict: PASS\n {4}audited_option: option-a\n {4}audited_plan_digest: aa\n/);
    expect(written).toMatch(/ {4}signoff_option: plan\n {4}signoff_plan_digest: bb\n/);
  });

  it('appendQualityLogEntry keeps signoff_option in the canonical serialization', async () => {
    vol.fromJSON({ [PATH]: VALID });
    const { doc } = readChangeMetadata(PATH, 'add-widget');
    appendQualityLogEntry(doc, { skill: 'prospec-plan', date: '2026-09-24', result: 'PASS', warnings: [], signoff_option: 'option-a' });
    await writeChangeMetadataDoc(PATH, doc, 'add-widget');
    const written = vol.readFileSync(PATH, 'utf-8') as string;
    expect(written).toMatch(/- skill: prospec-plan\n {4}date: 2026-09-24\n {4}result: PASS\n {4}warnings: \[\]\n {4}signoff_option: option-a/);
  });
});


describe('escalation provenance', () => {
  it('keeps ordinary close/count predicates separate from event and accepted receipts', () => {
    expect(isReviewCloseEntry({ skill: 'prospec-review' })).toBe(true);
    expect(isReviewRoundCountsEntry({ skill: 'prospec-review', round: 2 })).toBe(true);
    for (const extra of [{ escalation: {} }, { accepted: {} }]) {
      expect(isReviewCloseEntry({ skill: 'prospec-review', ...extra })).toBe(false);
      expect(isReviewRoundCountsEntry({ skill: 'prospec-review', round: 2, ...extra })).toBe(false);
    }
  });
  it('shares the configured legacy bound across result, streak and sign-off readers (R330-3)', () => {
    const failed = { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS', warnings: [] };
    const log = [failed, failed, { skill: 'prospec-plan', result: 'WARN', warnings: ['Manual override: old reason'] },
      { skill: 'prospec-plan', result: 'PASS', warnings: [], signoff_option: 'option-a' as const }];
    const history = reduceEscalationHistory(log, 2);
    expect(history.events).toHaveLength(1);
    expect(latestVerifierResult(log, 'prospec-plan', history)).toBe('FAIL');
    expect(planningFlawsStreak(log, 'prospec-plan', history)).toBe(2);
    expect(hasPlanSignoffAfterVerifier(log, history)).toBe(false);
    const belowBound = reduceEscalationHistory(log, 3);
    expect(latestVerifierResult(log, 'prospec-plan', belowBound)).toBe('WARN');
  });
  it('does not treat a blank manual marker as a verifier bypass', () => {
    expect(verifierGateResultOf({ skill: 'prospec-plan', result: 'WARN', warnings: ['Manual override:   '] })).toBeNull();
  });
  it('excludes event grants from verifier results despite a reasoned warning', () => {
    const entry = { skill: 'prospec-plan', result: 'WARN', warnings: ['Manual override: repair'],
      escalation: { kind: 'override' as const, event_id: 'e1', station: 'prospec-plan' as const, grant_id: 'g1', reason: 'repair' } };
    expect(verifierGateResultOf(entry)).toBeNull();
  });
});

it('persists event and accepted identity through the sole metadata writer', async () => {
  vol.fromJSON({ [PATH]: `${VALID}\n# authored tail\ncustom: keep\n` });
  const { doc } = readChangeMetadata(PATH, 'add-widget');
  appendQualityLogEntry(doc, {
    skill: 'prospec-escalation', date: '2026-10-05', result: 'WARN', warnings: [],
    escalation: { kind: 'trigger', event_id: 'review:1', station: 'prospec-review', trigger: 'oscillation' },
  });
  appendQualityLogEntry(doc, {
    skill: 'prospec-review', date: '2026-10-05', result: 'PASS', warnings: [],
    attempt_id: 'a1', accepted: { request_id: 'r1', artifact_digest: 'd1' },
  });
  await writeChangeMetadataDoc(PATH, doc, 'add-widget');
  const text = vol.readFileSync(PATH, 'utf8') as string;
  expect(text).toContain('# authored tail');
  expect(text).toContain('custom: keep');
  const { metadata } = readChangeMetadata(PATH, 'add-widget');
  expect(metadata.quality_log?.at(-2)?.escalation?.event_id).toBe('review:1');
  expect(metadata.quality_log?.at(-1)?.accepted?.request_id).toBe('r1');
  expect(metadata.quality_log?.at(-1)?.attempt_id).toBe('a1');
});

it('validates and exclusively publishes promotion metadata without replacing an existing record', async () => {
  vol.fromJSON({ [PATH]: VALID });
  const { metadata } = readChangeMetadata(PATH, 'add-widget');
  const create = () => writeChangeMetadataObject(PATH, metadata, { exclusive: true });
  await expect(create()).rejects.toMatchObject({ code: 'EEXIST' });
  expect(vol.readFileSync(PATH, 'utf8')).toBe(VALID);
  vol.unlinkSync(PATH);
  await expect(writeChangeMetadataObject(PATH, { ...metadata, related_modules: ['**bad**'] },
    { exclusive: true })).rejects.toThrow(MetadataValidationError);
  expect(vol.existsSync(PATH)).toBe(false);
  await create();
  expect(readChangeMetadata(PATH, 'add-widget').metadata).toEqual(metadata);
});
