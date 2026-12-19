import { describe, it, expect, vi, beforeEach } from 'vitest';
import { vol } from 'memfs';
import * as fs from 'node:fs';
import * as candidateReader from '../../../src/lib/plan-candidates.js';
import * as fsUtils from '../../../src/lib/fs-utils.js';
import { PLAN_VERSION_SIGNOFF_REMEDIES } from '../../../src/types/status.js';
import { generateSummary } from '../../../src/services/archive.service.js';
import { execute } from '../../../src/services/change-log.service.js';
import { execute as authorize } from '../../../src/services/change-direction.service.js';
import { execute as acceptance } from '../../../src/services/change-acceptance.service.js';
import { sha256 } from '../../../src/lib/repo-state.js';
import { planVersionDigest } from '../../../src/lib/escalation.js';
import { readChangeMetadata } from '../../../src/lib/change-metadata.js';
import { MetadataValidationError, PrerequisiteError } from '../../../src/types/errors.js';

vi.mock('node:fs', async () => {
  const memfs = await import('memfs');
  return { ...memfs.fs, default: memfs.fs };
});

beforeEach(() => {
  vol.reset();
});

const CWD = '/repo';
const PATH = '/repo/.prospec/changes/add-widget/metadata.yaml';

const METADATA = `name: add-widget
created_at: 2026-07-13T09:51:00.000Z
status: implemented
# note that must survive
scale: standard
`;

function seed(): void {
  vol.fromJSON({ [PATH]: METADATA });
}

describe('change-log service', () => {
  it('retains nested extension data in existing entries while appending a new station record', async () => {
    const raw = METADATA + `extension: { root: true }
quality_log:
  - skill: prospec-escalation
    date: old
    result: PASS
    warnings: []
    extension: { entry: true }
    escalation: { event_id: e1, station: prospec-plan, kind: resolve, extension: { event: true } }
    accepted: { request_id: r1, extension: { receipt: true } }
`;
    vol.fromJSON({ [PATH]: raw });
    const original = readChangeMetadata(PATH, 'add-widget').doc.toJS();
    await execute({ cwd: CWD, entry: { skill: 'prospec-verify', result: 'PASS', warnings: [] } });
    const result = readChangeMetadata(PATH, 'add-widget');
    expect(result.doc.toJS().quality_log[0]).toEqual(original.quality_log[0]);
    expect(result.metadata.quality_log?.[0]?.escalation).toMatchObject({ extension: { event: true } });
    expect(result.metadata.quality_log?.[0]?.accepted).toMatchObject({ extension: { receipt: true } });
    expect(result.metadata.extension).toEqual({ root: true });
    expect(result.metadata.quality_log).toHaveLength(2);
  });

  it('appends a review close entry without count fields and stamps today when no date given', async () => {
    seed();
    const result = await execute({
      cwd: CWD,
      entry: {
        skill: 'prospec-review',
        result: 'WARN',
        warnings: ['one unresolved major'],
        criticals_found: 1,
        criticals_fixed: 1,
        majors: 1,
      },
    });
    expect(result.changeName).toBe('add-widget');
    expect(result.entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const written = vol.readFileSync(PATH, 'utf-8') as string;
    expect(written).toContain('# note that must survive');
    expect(written).toContain('skill: prospec-review');
    expect(written).not.toContain('criticals_found');
    expect(written).not.toContain('criticals_fixed');
    expect(written).not.toContain('majors');
  });

  it('uses the explicit date and appends after existing entries', async () => {
    vol.fromJSON({
      [PATH]: `${METADATA}quality_log:
  - skill: prospec-ff
    date: 2026-07-29
    result: PASS
    warnings: []
`,
    });
    await execute({
      cwd: CWD,
      entry: { skill: 'prospec-verify', result: 'PASS', warnings: [], date: '2026-07-30' },
    });
    const written = vol.readFileSync(PATH, 'utf-8') as string;
    const ffIndex = written.indexOf('prospec-ff');
    const verifyIndex = written.indexOf('prospec-verify');
    expect(ffIndex).toBeGreaterThan(-1);
    expect(verifyIndex).toBeGreaterThan(ffIndex);
    expect(written).not.toContain('grade:');
    expect(written).toContain('date: 2026-07-30');
  });

  it.each(['S', 'A', 'B', 'C', 'D'] as const)('refuses composed verify grade %s before writing', async grade => {
    seed();
    const before = vol.toJSON();
    await expect(execute({ cwd: CWD, entry: { skill: 'prospec-verify', result: 'PASS', warnings: [], grade } }))
      .rejects.toThrow(/verify record/);
    expect(vol.toJSON()).toEqual(before);
  });

  it('refuses a malformed entry and leaves the file untouched', async () => {
    seed();
    await expect(
      execute({
        cwd: CWD,
        // @ts-expect-error — a grade in `result` is the canonical malformation.
        entry: { skill: 'prospec-verify', result: 'A', warnings: [] },
      }),
    ).rejects.toThrow();
    expect(vol.readFileSync(PATH, 'utf-8')).toBe(METADATA);
  });

  it('refuses to write when the existing metadata fails the schema', async () => {
    vol.fromJSON({ [PATH]: METADATA.replace('status: implemented', 'status: shipped') });
    await expect(
      execute({ cwd: CWD, entry: { skill: 's', result: 'PASS', warnings: [] } }),
    ).rejects.toThrow(MetadataValidationError);
  });
});

describe('change-log service — planning verifier report (REQ-SERVICES-109)', () => {
  const REPORT = '/repo/plan-verifier.json';
  const dims = (result: 'PASS' | 'WARN' | 'FLAWS' = 'PASS') =>
    Object.fromEntries(
      ['project_layering', 'blast_radius', 'state_safety', 'delta_spec', 'reuse'].map((d) => [d, { result, rationale: `${d} ok` }]),
    );
  const payload = (over: Record<string, unknown> = {}) => ({
    verdict: 'PASS',
    dimensions: dims(),
    evidence: 'audit text',
    warnings: [],
    ...over,
  });
  const seedReport = (json: unknown) => {
    seed();
    vol.writeFileSync(REPORT, typeof json === 'string' ? json : JSON.stringify(json));
  };
  const record = () => execute({ cwd: CWD, verifierReport: { skill: 'prospec-plan', path: REPORT } });
  const unchanged = () => expect(vol.readFileSync(PATH, 'utf-8')).toBe(METADATA);

  describe('plan confirmation', () => {
    const dir = '/repo/.prospec/changes/add-widget';
    const plan = '修正\n';
    const delta = 'Current Spec\n';
    const submit = (data: object) => {
      vol.writeFileSync(REPORT, JSON.stringify(data));
      return record();
    };
    const prepare = async (scale = 'standard') => {
      seedReport(payload({ verdict: 'WARN', mandatory: ['Correct dependency'] }));
      vol.writeFileSync(PATH, METADATA.replace('standard', scale));
      vol.writeFileSync(`${dir}/plan.md`, 'Original');
      vol.writeFileSync(`${dir}/delta-spec.md`, delta);
      const { entry } = await record();
      vol.writeFileSync(`${dir}/plan.md`, plan);
      return {
        kind: 'confirmation', base_attempt_id: entry.attempt_id, plan_sha256: sha256(plan), delta_sha256: sha256(delta),
        fixes: [{ item: 'Correct dependency', fixed: true }], diff_check: 'Only dependency changed',
        spec_check: 'All clauses hold', evidence: 'Layering now follows conventions', verdict: 'WARN', warnings: ['Optional test'],
      };
    };

    it('records only relayed warnings and replays before checking whether the base is superseded', async () => {
      const report = await prepare();
      const { entry } = await submit(report);
      expect(entry).toMatchObject({
        verifier_kind: 'confirmation', verifier_verdict: 'WARN', result: 'WARN', warnings: report.warnings,
        audited_plan_digest: planVersionDigest(plan, delta),
      });
      await submit(payload());
      const bytes = vol.readFileSync(PATH, 'utf8');
      expect(await submit(report)).toMatchObject({ replay: true, entry });
      await expect(submit({ ...report, evidence: 'New' })).rejects.toThrow(PrerequisiteError);
      expect(vol.readFileSync(PATH, 'utf8')).toBe(bytes);
    });

    it.each(['plan.md', 'delta-spec.md', 'wrong id', 'missing base', 'quick', 'backfill', 'full without decision', 'tasks'])(
      'refuses %s without writing', async scenario => {
        const report = await prepare(scenario === 'full without decision' ? 'full' :
          ['quick', 'backfill'].includes(scenario) ? scenario : 'standard');
        if (scenario.endsWith('.md')) vol.unlinkSync(`${dir}/${scenario}`);
        if (scenario === 'wrong id') report.base_attempt_id = 'other';
        if (scenario === 'missing base') vol.writeFileSync(PATH, METADATA);
        vol.writeFileSync(REPORT, JSON.stringify(report));
        const bytes = vol.readFileSync(PATH, 'utf8');
        await expect(execute({ cwd: CWD, verifierReport: {
          skill: scenario === 'tasks' ? 'prospec-tasks' : 'prospec-plan', path: REPORT,
        } })).rejects.toThrow(PrerequisiteError);
        expect(vol.readFileSync(PATH, 'utf8')).toBe(bytes);
      },
    );

    it.each(['plan_sha256', 'delta_sha256'])('rejects stale %s', async key => {
      const report = await prepare();
      const bytes = vol.readFileSync(PATH, 'utf8');
      await expect(submit({ ...report, [key]: sha256('old') })).rejects.toThrow(PrerequisiteError);
      expect(vol.readFileSync(PATH, 'utf8')).toBe(bytes);
    });

    it('refuses invented, repeated and gratuitous fixes without changing the log', async () => {
      const report = await prepare();
      const before = vol.readFileSync(PATH, 'utf8');
      for (const items of [['unknown'], ['Correct dependency', 'unknown'], ['Correct dependency', 'Correct dependency']]) {
        await expect(submit({ ...report, fixes: items.map(item => ({ item, fixed: true })) })).rejects.toThrow(/mandatory/);
      }
      expect(vol.readFileSync(PATH, 'utf8')).toBe(before);
      const clean = await submit(payload());
      await expect(submit({ ...report, base_attempt_id: clean.entry.attempt_id })).rejects.toThrow(PrerequisiteError);
    });

    it('requires the same full-scale recommendation', async () => {
      const report = await prepare('full');
      vol.mkdirSync(`${dir}/candidates`, { recursive: true });
      const recommend = (option: string) => vol.writeFileSync(`${dir}/candidates/decision.json`, JSON.stringify({
        recommended_option: option, graded_by: 'in-session', rationale: 'x',
        evaluation_matrix: ['blast_radius_complexity', 'constitution_layering', 'extensibility_simplicity']
          .map(dimension => ({ dimension, winner: 'tie', score_rationale: 'x' })),
      }));
      recommend('option-a');
      const base = await submit(payload({ verdict: 'WARN', mandatory: ['Correct dependency'] }));
      report.base_attempt_id = base.entry.attempt_id;
      expect(base.entry.audited_option).toBe('option-a');
      recommend('option-b');
      const bytes = vol.readFileSync(PATH, 'utf8');
      await expect(submit(report)).rejects.toThrow(PrerequisiteError);
      expect(vol.readFileSync(PATH, 'utf8')).toBe(bytes);
    });
  });

  it('records a PASS report as result PASS under the station skill', async () => {
    seedReport(payload());
    const result = await record();
    expect(result.entry).toMatchObject({ skill: 'prospec-plan', result: 'PASS', warnings: [], verifier_kind: 'full', verifier_verdict: 'PASS' });
    const written = vol.readFileSync(PATH, 'utf-8') as string;
    expect(written).toContain('skill: prospec-plan');
    // the sink's provenance stamp — what tells the router this entry IS the verifier's verdict
    expect(written).toContain('verifier_verdict: PASS');
  });

  it('stamps the plan verifier entry with the decision.json recommendation it audited, and only a valid one', async () => {
    const decision = {
      recommended_option: 'option-b',
      evaluation_matrix: ['blast_radius_complexity', 'constitution_layering', 'extensibility_simplicity'].map((dimension) => ({ dimension, winner: 'tie', score_rationale: 'x' })),
      rationale: 'x',
      graded_by: 'in-session',
    };
    const decisionPath = '/repo/.prospec/changes/add-widget/candidates/decision.json';
    const seedDecision = (value: unknown) => {
      vol.mkdirSync('/repo/.prospec/changes/add-widget/candidates', { recursive: true });
      vol.writeFileSync(decisionPath, JSON.stringify(value));
    };
    seedReport(payload());
    seedDecision(decision);
    expect((await record()).entry.audited_option).toBe('option-b');
    expect(vol.readFileSync(PATH, 'utf-8')).toContain('audited_option: option-b');

    seedReport(payload());
    seedDecision({ ...decision, graded_by: undefined });
    expect((await record()).entry.audited_option).toBeUndefined();
    await expect(execute({ cwd: CWD, entry: { skill: 'prospec-plan', result: 'PASS', warnings: [], audited_option: 'option-a' } })).rejects.toThrow(/may not carry verifier_verdict or audited_option/);
  });

  it('stamps a plan verifier entry with the plan version it audited, and only for the plan station', async () => {
    seedReport(payload());
    vol.writeFileSync('/repo/.prospec/changes/add-widget/plan.md', '# Plan\n');
    vol.writeFileSync('/repo/.prospec/changes/add-widget/delta-spec.md', '# Delta\n');
    const entry = (await record()).entry;
    expect(entry.audited_plan_digest).toBe(planVersionDigest('# Plan\n', '# Delta\n'));
    expect(vol.readFileSync(PATH, 'utf-8')).toContain(`audited_plan_digest: ${planVersionDigest('# Plan\n', '# Delta\n')}`);

    const tasksPayload = {
      verdict: 'PASS', evidence: 'audit text', warnings: [],
      dimensions: Object.fromEntries(['bidirectional_coverage', 'dag_topological_order', 'tdd_module_closure', 'task_sizing_schema']
        .map((d) => [d, { result: 'PASS', rationale: 'ok' }])),
    };
    vol.writeFileSync(REPORT, JSON.stringify(tasksPayload));
    const tasksEntry = (await execute({ cwd: CWD, verifierReport: { skill: 'prospec-tasks', path: REPORT } })).entry;
    expect(tasksEntry.audited_plan_digest).toBeUndefined();
    expect(tasksEntry.verifier_kind).toBe('full');
  });

  it.each(['audited_plan_digest', 'signoff_plan_digest', 'verifier_kind', 'direction', 'mandatory', 'verifier_resolution'])('refuses a composed entry forging %s', async (field) => {
    seed();
    await expect(
      execute({ cwd: CWD, entry: { skill: 'prospec-plan', result: 'PASS', warnings: [], [field]: 'abc' } }),
    ).rejects.toThrow(new RegExp(field));
    unchanged();
  });

  it('maps FLAWS to FAIL and folds the payload warnings plus each non-PASS dimension rationale into warnings', async () => {
    seedReport(payload({ verdict: 'FLAWS', dimensions: { ...dims(), reuse: { result: 'FLAWS', rationale: 'owner bypassed' } }, warnings: ['tighten step 3'] }));
    const result = await record();
    expect(result.entry.result).toBe('FAIL');
    expect(result.entry.verifier_verdict).toBe('FLAWS');
    expect(result.entry.warnings).toEqual(['tighten step 3', 'reuse: owner bypassed']);
  });

  it('maps WARN to WARN', async () => {
    seedReport(payload({ verdict: 'WARN', dimensions: { ...dims(), blast_radius: { result: 'WARN', rationale: 'wide' } } }));
    expect((await record()).entry).toMatchObject({ result: 'WARN', warnings: ['blast_radius: wide'] });
  });

  it.each([
    ['unknown verdict enum', payload({ verdict: 'FLAW' }), /verdict/],
    ['lower-case verdict is not normalized', payload({ verdict: 'flaws' }), /verdict/],
    ['missing dimension key', payload({ dimensions: Object.fromEntries(Object.entries(dims()).filter(([k]) => k !== 'reuse')) }), /reuse/],
    ['extra top-level key', payload({ extra: 1 }), /extra|Unrecognized/],
    ['extra dimension', payload({ dimensions: { ...dims(), bonus: { result: 'PASS', rationale: 'x' } } }), /bonus|Unrecognized/],
    ['missing evidence', Object.fromEntries(Object.entries(payload()).filter(([k]) => k !== 'evidence')), /evidence/],
    ['multi-line rationale', payload({ dimensions: { ...dims(), reuse: { result: 'PASS', rationale: 'a\nb' } } }), /single line/],
    ['over-ceiling warning', payload({ warnings: ['x'.repeat(501)] }), /ceiling/],
  ])('refuses %s before any write', async (_label, json, message) => {
    seedReport(json);
    await expect(record()).rejects.toThrow(PrerequisiteError);
    await expect(record()).rejects.toThrow(message);
    unchanged();
  });

  it('refuses a skill without a verifier report contract before reading the file', async () => {
    seed();
    await expect(execute({ cwd: CWD, verifierReport: { skill: 'prospec-review', path: '/repo/none.json' } })).rejects.toThrow(/not defined for skill/);
    unchanged();
  });

  it('refuses a missing file and non-JSON content', async () => {
    seed();
    await expect(record()).rejects.toThrow(/not found/);
    seedReport('{ not json');
    await expect(record()).rejects.toThrow(/not valid JSON/);
    unchanged();
  });

  it('refuses a composed entry alongside a verifier report, and neither', async () => {
    seedReport(payload());
    await expect(
      execute({ cwd: CWD, entry: { skill: 'prospec-plan', result: 'PASS', warnings: [] }, verifierReport: { skill: 'prospec-plan', path: REPORT } }),
    ).rejects.toThrow(/More than one verdict source/);
    await expect(execute({ cwd: CWD })).rejects.toThrow(/Nothing to record/);
    unchanged();
  });

  it('validates a tasks verifier report against its own four dimensions', async () => {
    seed();
    const tasksDims = Object.fromEntries(
      ['bidirectional_coverage', 'dag_topological_order', 'tdd_module_closure', 'task_sizing_schema'].map((d) => [d, { result: 'PASS', rationale: 'ok' }]),
    );
    vol.writeFileSync(REPORT, JSON.stringify({ verdict: 'PASS', dimensions: tasksDims, evidence: 'e' }));
    expect((await execute({ cwd: CWD, verifierReport: { skill: 'prospec-tasks', path: REPORT } })).entry.skill).toBe('prospec-tasks');
    vol.writeFileSync(REPORT, JSON.stringify({ verdict: 'PASS', dimensions: dims(), evidence: 'e' }));
    await expect(execute({ cwd: CWD, verifierReport: { skill: 'prospec-tasks', path: REPORT } })).rejects.toThrow(PrerequisiteError);
  });
});

describe('change-log service — review round counts audit (REQ-SERVICES-112, REQ-CLI-025, REQ-TESTS-121)', () => {
  const ROUND_1_COUNTS = `${METADATA}quality_log:
  - skill: prospec-review
    date: '2026-09-19'
    result: PASS
    warnings: []
    round: 1
    criticals_found: 0
    criticals_fixed: 0
    majors: 0
`;

  it('records log_mismatch warning, coerces PASS to WARN, and leaves CLI truth untouched when count flag differs', async () => {
    vol.fromJSON({ [PATH]: ROUND_1_COUNTS });
    const result = await execute({
      cwd: CWD,
      entry: {
        skill: 'prospec-review',
        result: 'PASS',
        warnings: [],
        criticals_found: 2,
        majors: 1,
      },
    });

    expect(result.entry.result).toBe('WARN');
    expect(result.entry.warnings).toEqual([
      'log_mismatch: criticals_found expected 0 got 2, majors expected 0 got 1',
    ]);
    expect(result.entry.criticals_found).toBeUndefined();
    expect(result.entry.majors).toBeUndefined();
    expect(result.entry.round).toBeUndefined();

    // Verify truth entry was NOT overwritten
    const written = vol.readFileSync(PATH, 'utf-8') as string;
    expect(written).toContain('round: 1\n    criticals_found: 0');
  });

  it('records no log_mismatch warning and preserves result when supplied count flags match', async () => {
    vol.fromJSON({
      [PATH]: `${METADATA}quality_log:
  - skill: prospec-review
    date: '2026-09-19'
    result: WARN
    warnings: []
    round: 1
    criticals_found: 1
    criticals_fixed: 0
    majors: 2
`,
    });
    const result = await execute({
      cwd: CWD,
      entry: {
        skill: 'prospec-review',
        result: 'PASS',
        warnings: [],
        criticals_found: 1,
        criticals_fixed: 0,
        majors: 2,
      },
    });

    expect(result.entry.result).toBe('PASS');
    expect(result.entry.warnings).toEqual([]);
    expect(result.entry.criticals_found).toBeUndefined();
  });

  it('records no log_mismatch warning when count flags are omitted', async () => {
    vol.fromJSON({ [PATH]: ROUND_1_COUNTS });
    const result = await execute({
      cwd: CWD,
      entry: {
        skill: 'prospec-review',
        result: 'PASS',
        warnings: [],
      },
    });

    expect(result.entry.result).toBe('PASS');
    expect(result.entry.warnings).toEqual([]);
  });

  it('skips audit when no prior prospec-review counts entry exists', async () => {
    seed();
    const result = await execute({
      cwd: CWD,
      entry: {
        skill: 'prospec-review',
        result: 'PASS',
        warnings: [],
        criticals_found: 5,
      },
    });

    expect(result.entry.result).toBe('PASS');
    expect(result.entry.warnings).toEqual([]);
    expect(result.entry.criticals_found).toBeUndefined();
  });

  it('compares against highest-round counts entry when multiple rounds exist', async () => {
    vol.fromJSON({
      [PATH]: `${METADATA}quality_log:
  - skill: prospec-review
    date: '2026-09-19'
    result: WARN
    warnings: []
    round: 1
    criticals_found: 3
    criticals_fixed: 0
    majors: 0
  - skill: prospec-review
    date: '2026-09-19'
    result: WARN
    warnings: []
  - skill: prospec-review
    date: '2026-09-19'
    result: PASS
    warnings: []
    round: 2
    criticals_found: 0
    criticals_fixed: 3
    majors: 0
`,
    });

    // Matches round 2 (highest round) -> no mismatch
    const matching = await execute({
      cwd: CWD,
      entry: {
        skill: 'prospec-review',
        result: 'PASS',
        warnings: [],
        criticals_found: 0,
        criticals_fixed: 3,
        majors: 0,
      },
    });
    expect(matching.entry.warnings).toEqual([]);

    // Mismatches round 2 -> log_mismatch
    const mismatch = await execute({
      cwd: CWD,
      entry: {
        skill: 'prospec-review',
        result: 'PASS',
        warnings: [],
        criticals_found: 3,
      },
    });
    expect(mismatch.entry.result).toBe('WARN');
    expect(mismatch.entry.warnings).toEqual([
      'log_mismatch: criticals_found expected 0 got 3',
    ]);
  });
});

describe('change-log service — plan sign-off (REQ-SERVICES-117)', () => {
  const DIR = '/repo/.prospec/changes/add-widget';
  const PLAN_METADATA = `name: add-widget
created_at: 2026-07-13T09:51:00.000Z
status: plan
scale: full
quality_log:
  - skill: prospec-plan
    date: 2026-09-24
    result: WARN
    warnings:
      - sizing note
    verifier_verdict: WARN
    audited_option: option-a
`;
  const candidate = (id: string) =>
    JSON.stringify({ id, title: id, overview: 'o', trade_offs: { pros: [], cons: [], blast_radius: 'b' } });
  const decision = (overrides: Record<string, unknown> = {}) =>
    `${JSON.stringify(
      {
        recommended_option: 'option-a',
        evaluation_matrix: [
          { dimension: 'blast_radius_complexity', winner: 'option-a', score_rationale: 'x' },
          { dimension: 'constitution_layering', winner: 'tie', score_rationale: 'x' },
          { dimension: 'extensibility_simplicity', winner: 'option-a', score_rationale: 'x' },
        ],
        rationale: 'in-session',
        graded_by: 'in-session',
        ...overrides,
      },
      null,
      2,
    )}\n`;
  function seedPlan(files: Record<string, string | null> = {}): void {
    const tree: Record<string, string> = {
      [PATH]: PLAN_METADATA,
      [`${DIR}/candidates/option-a.json`]: candidate('option-a'),
      [`${DIR}/candidates/option-b.json`]: candidate('option-b'),
      [`${DIR}/candidates/decision.json`]: decision(),
    };
    for (const [file, content] of Object.entries(files)) {
      if (content === null) delete tree[file];
      else tree[file] = content;
    }
    vol.fromJSON(tree);
  }
  const snapshot = () => vol.toJSON();

  it('records the sign-off: decision.json graded_by → human, then a stamped PASS entry', async () => {
    seedPlan();
    const result = await execute({
      cwd: CWD,
      signoff: { skill: 'prospec-plan', option: 'option-a', notes: ['looks right'], date: '2026-09-25' },
    });
    expect(result.entry).toEqual({
      skill: 'prospec-plan',
      date: '2026-09-25',
      result: 'PASS',
      warnings: ['looks right'],
      signoff_option: 'option-a',
      // the fixture has neither file, and that absence is itself the signed version
      signoff_plan_digest: planVersionDigest(null, null),
    });
    const written = JSON.parse(vol.readFileSync(`${DIR}/candidates/decision.json`, 'utf-8') as string);
    expect(written.graded_by).toBe('human');
    expect(written.recommended_option).toBe('option-a');
    expect(vol.readFileSync(PATH, 'utf-8')).toContain('signoff_option: option-a');
  });

  it('is idempotent to re-run after a partial failure left decision.json already human', async () => {
    seedPlan({ [`${DIR}/candidates/decision.json`]: decision({ graded_by: 'human' }) });
    await execute({ cwd: CWD, signoff: { skill: 'prospec-plan', option: 'option-a' } });
    expect(vol.readFileSync(PATH, 'utf-8')).toContain('signoff_option: option-a');
  });

  it('accepts hybrid without a candidate file when the decision recommends hybrid', async () => {
    seedPlan({
      [PATH]: PLAN_METADATA.replace('audited_option: option-a', 'audited_option: hybrid'),
      [`${DIR}/candidates/decision.json`]: decision({ recommended_option: 'hybrid', hybrid_recommendation: 'a + b' }),
    });
    const result = await execute({ cwd: CWD, signoff: { skill: 'prospec-plan', option: 'hybrid' } });
    expect(result.entry.signoff_option).toBe('hybrid');
  });

  const refusals: Array<[string, () => void, { skill?: string; option?: string }, RegExp]> = [
    ['a non-plan skill', () => seedPlan(), { skill: 'prospec-tasks' }, /not defined for skill/],
    ['an unknown option', () => seedPlan(), { option: 'option-z' }, /not one of/],
    ['no plan verifier result', () => seedPlan({ [PATH]: PLAN_METADATA.replace(/quality_log:[\s\S]*/, '') }), {}, /No plan verifier result/],
    ['a latest verifier FAIL', () => seedPlan({ [PATH]: PLAN_METADATA.replace('result: WARN', 'result: FAIL').replace('verifier_verdict: WARN', 'verifier_verdict: FLAWS') }), {}, /is FAIL/],
    ['a missing candidate file', () => seedPlan({ [`${DIR}/candidates/option-a.json`]: null }), {}, /recommended_option 'option-a' is not a valid candidate/],
    ['a candidate file carrying another id', () => seedPlan({ [`${DIR}/candidates/option-a.json`]: candidate('option-b') }), {}, /option-a\.json: file name does not match its id/],
    ['a matrix winner naming no valid candidate', () => seedPlan({ [`${DIR}/candidates/option-b.json`]: null, [`${DIR}/candidates/decision.json`]: decision({ evaluation_matrix: [
      { dimension: 'blast_radius_complexity', winner: 'option-b', score_rationale: 'x' },
      { dimension: 'constitution_layering', winner: 'tie', score_rationale: 'x' },
      { dimension: 'extensibility_simplicity', winner: 'option-a', score_rationale: 'x' },
    ] }) }), {}, /blast_radius_complexity winner 'option-b' is not a valid candidate/],
    ['a hybrid recommendation without its text', () => seedPlan({ [`${DIR}/candidates/decision.json`]: decision({ recommended_option: 'hybrid' }) }), { option: 'hybrid' }, /hybrid needs a hybrid_recommendation/],
    ['a hybrid recommendation over one valid candidate', () => seedPlan({ [`${DIR}/candidates/option-b.json`]: null, [`${DIR}/candidates/decision.json`]: decision({ recommended_option: 'hybrid', hybrid_recommendation: 'a + b' }) }), { option: 'hybrid' }, /hybrid needs at least two valid candidates/],
    ['a missing decision.json', () => seedPlan({ [`${DIR}/candidates/decision.json`]: null }), {}, /decision\.json is missing/],
    ['a legacy decision.json without graded_by', () => seedPlan({ [`${DIR}/candidates/decision.json`]: decision({ graded_by: undefined }) }), {}, /failed validation/],
    ['an option other than the recommendation', () => seedPlan(), { option: 'option-b' }, /differs from decision\.json recommended_option/],
    ['a decision rewritten after the verifier audited another option', () => seedPlan({ [`${DIR}/candidates/decision.json`]: decision({ recommended_option: 'option-b' }) }), { option: 'option-b' }, /the latest plan verifier report audited option-a/],
    ['a recommendation changed after the audit behind a Break-Glass WARN', () => seedPlan({
      [PATH]: `${PLAN_METADATA}  - skill: prospec-plan\n    date: 2026-09-24\n    result: WARN\n    warnings:\n      - "Manual override: accept"\n`,
      [`${DIR}/candidates/decision.json`]: decision({ recommended_option: 'option-b' }),
    }), { option: 'option-b' }, /the latest plan verifier report audited option-a/],
    ['a Break-Glass override with no verifier report at all', () => seedPlan({
      [PATH]: PLAN_METADATA.replace(/ {2}- skill: prospec-plan[\s\S]*/, '  - skill: prospec-plan\n    date: 2026-09-24\n    result: WARN\n    warnings:\n      - "Manual override: verifier unavailable"\n'),
    }), {}, /No plan verifier report is recorded \(only a Break-Glass override\)/],
    ['a verifier entry recorded before decision.json existed', () => seedPlan({ [PATH]: PLAN_METADATA.replace('    audited_option: option-a\n', '') }), {}, /stamps no audited recommendation/],
  ];

  it.each(refusals)('refuses %s and writes nothing', async (_label, arrange, overrides, message) => {
    arrange();
    const before = snapshot();
    await expect(
      execute({ cwd: CWD, signoff: { skill: overrides.skill ?? 'prospec-plan', option: overrides.option ?? 'option-a' } }),
    ).rejects.toThrow(message);
    expect(snapshot()).toEqual(before);
  });

  it('refuses a candidate sign-off when the plan changed after the verifier audited it', async () => {
    seedPlan({
      [PATH]: PLAN_METADATA.replace('    audited_option: option-a\n', `    audited_option: option-a\n    audited_plan_digest: ${planVersionDigest('# v1\n', null)}\n`),
      [`${DIR}/plan.md`]: '# v2\n',
    });
    const before = snapshot();
    await expect(execute({ cwd: CWD, signoff: { skill: 'prospec-plan', option: 'option-a' } })).rejects.toThrow(/plan\.md or delta-spec\.md changed after the latest plan verifier report/);
    expect(snapshot()).toEqual(before);
  });

  it('refuses a plan-version sign-off at full scale, which signs a candidate option', async () => {
    seedPlan();
    const before = snapshot();
    await expect(execute({ cwd: CWD, signoff: { skill: 'prospec-plan', option: 'plan' } })).rejects.toThrow(/scale: full signs a candidate option/);
    expect(snapshot()).toEqual(before);
  });

  it('names the remedies when the decision cannot be signed', async () => {
    seedPlan({ [`${DIR}/candidates/decision.json`]: null });
    await expect(execute({ cwd: CWD, signoff: { skill: 'prospec-plan', option: 'option-a' } })).rejects.toMatchObject({
      suggestion: expect.stringMatching(/record the plan verifier report after candidates\/decision\.json is written.*add `graded_by` to a legacy decision\.json and re-record the plan verifier.*PROSPEC_PAUSE_AT/),
    });
  });

  it('names the re-selection path when the option differs from the recommendation', async () => {
    seedPlan();
    await expect(execute({ cwd: CWD, signoff: { skill: 'prospec-plan', option: 'option-b' } })).rejects.toMatchObject({
      suggestion: expect.stringMatching(/revise plan\.md.*re-record the plan verifier/),
    });
  });

  it('refuses a composed entry forging signoff_option', async () => {
    seedPlan();
    const before = snapshot();
    await expect(
      execute({ cwd: CWD, entry: { skill: 'prospec-plan', result: 'PASS', warnings: [], signoff_option: 'option-a' } }),
    ).rejects.toThrow(/may not carry signoff_option/);
    expect(snapshot()).toEqual(before);
  });

  it('refuses two verdict sources, and names all three forms when none is given', async () => {
    seedPlan();
    await expect(
      execute({ cwd: CWD, entry: { skill: 'prospec-plan', result: 'PASS', warnings: [] }, signoff: { skill: 'prospec-plan', option: 'option-a' } }),
    ).rejects.toThrow(PrerequisiteError);
    await expect(execute({ cwd: CWD })).rejects.toThrow(/--result, --verifier-report or --signoff/);
  });
});


describe('change-log service — plan-version sign-off (REQ-SERVICES-117)', () => {
  const DIR = '/repo/.prospec/changes/add-widget';
  const PLAN = '# Plan\n';
  const DELTA = '# Delta\n';
  const V = planVersionDigest(PLAN, DELTA);
  const verifier = (digest?: string) =>
    `  - skill: prospec-plan\n    date: 2026-09-24\n    result: PASS\n    warnings: []\n    verifier_verdict: PASS\n` +
    (digest === undefined ? '' : `    audited_plan_digest: ${digest}\n`);
  const metadata = (log: string, scale = 'standard') =>
    `name: add-widget\ncreated_at: 2026-07-13T09:51:00.000Z\nstatus: plan\nscale: ${scale}\nquality_log:\n${log}`;
  const seedStandard = (log: string, scale?: string, plan = PLAN) =>
    vol.fromJSON({ [PATH]: metadata(log, scale), [`${DIR}/plan.md`]: plan, [`${DIR}/delta-spec.md`]: DELTA });
  const sign = (notes: string[] = []) =>
    execute({ cwd: CWD, signoff: { skill: 'prospec-plan', option: 'plan', notes, date: '2026-09-25' } });

  it('signs the audited plan version without any candidate file', async () => {
    seedStandard(verifier(V));
    const result = await sign(['change the retry bound to 2, then continue']);
    expect(result.entry).toEqual({
      skill: 'prospec-plan', date: '2026-09-25', result: 'PASS',
      warnings: ['change the retry bound to 2, then continue'],
      signoff_option: 'plan', signoff_plan_digest: V,
    });
    expect(vol.existsSync(`${DIR}/candidates`)).toBe(false);
    expect(vol.readFileSync(PATH, 'utf-8')).toContain(`signoff_option: plan\n    signoff_plan_digest: ${V}`);
  });

  it('accepts a verifier report recorded before the plan-version stamp by position, and stamps the current version', async () => {
    seedStandard(verifier());
    expect((await sign()).entry.signoff_plan_digest).toBe(V);
  });

  const refusals: Array<[string, () => void, RegExp]> = [
    ['a plan changed after the verifier audit', () => seedStandard(verifier(planVersionDigest('# Old\n', DELTA))), /changed after the latest plan verifier report audited it/],
    ['only a Break-Glass override', () => seedStandard('  - skill: prospec-plan\n    date: 2026-09-24\n    result: WARN\n    warnings:\n      - "Manual override: verifier down"\n'), /No plan verifier report is recorded \(only a Break-Glass override\)/],
    ['a latest verifier FAIL', () => seedStandard(verifier(V).replace('result: PASS', 'result: FAIL').replace('verifier_verdict: PASS', 'verifier_verdict: FLAWS')), /is FAIL/],
    ['a scale without a plan', () => seedStandard(verifier(V), 'quick'), /scale: quick has no plan/],
  ];
  it.each(refusals)('refuses %s and writes nothing', async (_label, arrange, message) => {
    arrange();
    const before = vol.toJSON();
    await expect(sign()).rejects.toThrow(message);
    expect(vol.toJSON()).toEqual(before);
  });

  it('names recording a new verifier report for the current plan when the plan changed', async () => {
    seedStandard(verifier(planVersionDigest('# Old\n', DELTA)));
    await expect(sign()).rejects.toMatchObject({ suggestion: expect.stringMatching(/Run the plan verifier on the current plan and record its new report/) });
  });

  it('keeps the candidate rules for a candidate option at standard scale, with the plan-version remedy', async () => {
    seedStandard(verifier(V));
    const before = vol.toJSON();
    await expect(execute({ cwd: CWD, signoff: { skill: 'prospec-plan', option: 'option-a' } })).rejects.toMatchObject({
      message: expect.stringMatching(/decision\.json is missing/),
      suggestion: expect.stringMatching(/^At scale: standard, sign the audited plan version with `--signoff plan`/),
    });
    await expect(execute({ cwd: CWD, signoff: { skill: 'prospec-plan', option: 'option-a' } })).rejects.toMatchObject({
      suggestion: expect.stringContaining(PLAN_VERSION_SIGNOFF_REMEDIES),
    });
    expect(vol.toJSON()).toEqual(before);
  });

  it('refuses when the plan changes between the read and the write', async () => {
    seedStandard(verifier(V));
    const realCapture = fsUtils.captureFileInputs;
    const capture = vi.spyOn(fsUtils, 'captureFileInputs').mockImplementation((paths) => {
      const result = realCapture(paths);
      if ('plan' in paths) vol.writeFileSync(`${DIR}/plan.md`, '# Plan, edited mid-sign-off\n');
      return result;
    });
    try {
      await expect(sign()).rejects.toThrow(/changed before the sign-off was recorded/);
      expect(vol.readFileSync(PATH, 'utf-8')).not.toContain('signoff_option');
    } finally {
      capture.mockRestore();
    }
  });

  it('refuses when quality_log changes between the read and the write', async () => {
    seedStandard(verifier(V));
    // race a concurrent verifier write against the sign-off's plan-version read
    const original = vol.readFileSync(PATH, 'utf-8') as string;
    const realCapture = fsUtils.captureFileInputs;
    const capture = vi.spyOn(fsUtils, 'captureFileInputs').mockImplementation((paths) => {
      const result = realCapture(paths);
      if ('plan' in paths) vol.writeFileSync(PATH, `${original}  - skill: prospec-plan\n    date: 2026-09-25\n    result: FAIL\n    warnings: []\n    verifier_verdict: FLAWS\n`);
      return result;
    });
    try {
      await expect(sign()).rejects.toThrow(/changed before the sign-off was recorded/);
      expect(vol.readFileSync(PATH, 'utf-8')).toContain('verifier_verdict: FLAWS');
      expect(vol.readFileSync(PATH, 'utf-8')).not.toContain('signoff_option');
    } finally {
      capture.mockRestore();
    }
  });

  it('names the plan-version remedy, not the candidate one, when there is nothing to sign', async () => {
    seedStandard('  - skill: prospec-plan\n    date: 2026-09-24\n    result: WARN\n    warnings:\n      - "Manual override: verifier down"\n');
    await expect(sign()).rejects.toMatchObject({ suggestion: expect.stringMatching(/current plan\.md and delta-spec\.md.*PROSPEC_PAUSE_AT/) });
  });
});

describe('planning escalation admission', () => {
  const reportPath = '/repo/report.json';
  const changeDir = '/repo/.prospec/changes/add-widget';
  const writeReport = (verdict: 'PASS' | 'FLAWS', evidence: string, warnings: string[] = []) => {
    vol.writeFileSync(reportPath, JSON.stringify({ verdict, evidence, warnings, dimensions: Object.fromEntries(
      ['project_layering', 'blast_radius', 'state_safety', 'delta_spec', 'reuse'].map((key) => [key, { result: verdict, rationale: evidence }]),
    ) }));
  };
  const record = () => execute({ cwd: CWD, change: 'add-widget', verifierReport: { skill: 'prospec-plan', path: reportPath } });
  const init = () => {
    seed();
    vol.writeFileSync('/repo/.prospec.yaml', 'version: "2.3.0"\nproject:\n  name: fixture\nworkflow:\n  max_station_retries: 1\n');
    vol.writeFileSync(`${changeDir}/proposal.md`, 'scope one');
  };
  const escalateTwice = async () => {
    init();
    writeReport('FLAWS', 'first'); await record();
    writeReport('FLAWS', 'second'); await record();
  };
  it('deduplicates accepted replay and gates changed causal inputs at the configured bound', async () => {
    await escalateTwice();
    const before = vol.readFileSync(PATH, 'utf8');
    await record();
    expect(vol.readFileSync(PATH, 'utf8')).toBe(before);
    vol.writeFileSync(`${changeDir}/proposal.md`, 'scope two');
    await expect(record()).rejects.toMatchObject({ code: 'ESCALATION_REFUSED' });
    expect(vol.readFileSync(PATH, 'utf8')).toBe(before);
  });
  it('does not mint a grant from report warnings and requires explicit nonempty authorization', async () => {
    init(); writeReport('FLAWS', 'first', ['Manual override: report data']); await record();
    writeReport('FLAWS', 'second'); await record();
    const before = vol.readFileSync(PATH, 'utf8') as string;
    expect(before).not.toContain('kind: override');
    await expect(execute({ cwd: CWD, entry: { skill: 'prospec-plan', result: 'WARN', warnings: ['Manual override:   '] } })).rejects.toThrow(/reason/i);
    await expect(execute({ cwd: CWD, entry: { skill: 'prospec-tasks', result: 'WARN', warnings: ['Manual override: wrong station'] } })).rejects.toThrow(/station/i);
    expect(vol.readFileSync(PATH, 'utf8')).toBe(before);
    await execute({ cwd: CWD, entry: { skill: 'prospec-plan', result: 'WARN', warnings: ['Manual override: developer approved the revised approach'] } });
    writeReport('FLAWS', 'third'); await record();
    const consumed = vol.readFileSync(PATH, 'utf8') as string;
    expect(consumed).toContain('kind: consume');
    await record();
    expect(vol.readFileSync(PATH, 'utf8')).toBe(consumed);
    writeReport('FLAWS', 'fourth');
    await expect(record()).rejects.toMatchObject({ code: 'ESCALATION_REFUSED' });
  });
  it('does not overwrite a newer verdict when an older accepted report is replayed', async () => {
    init(); writeReport('FLAWS', 'first'); await record();
    writeReport('PASS', 'fixed'); await record();
    const before = vol.readFileSync(PATH, 'utf8');
    writeReport('FLAWS', 'first'); await record();
    expect(vol.readFileSync(PATH, 'utf8')).toBe(before);
  });
  it('refuses caller-composed sink-owned fields before writing', async () => {
    seed();
    await expect(execute({ cwd: CWD, entry: { skill: 'prospec-plan', result: 'PASS', warnings: [],
      attempt_id: 'forged', accepted: { request_id: 'forged' },
    } })).rejects.toThrow(/sink-owned/i);
    expect(vol.readFileSync(PATH, 'utf8')).toBe(METADATA);
  });
  it.each([0, 1, 2])('preserves %i saved events and unused grants when metadata persistence fails', async (count) => {
    init();
    for (let index = 0; index < count; index++) {
      writeReport('FLAWS', `attempt ${index}`); await record();
    }
    if (count === 2) await execute({ cwd: CWD, entry: { skill: 'prospec-plan', result: 'WARN', warnings: ['Manual override: one attempt'] } });
    const before = vol.readFileSync(PATH, 'utf8');
    writeReport('FLAWS', 'new attempt');
    const spy = vi.spyOn(fs.promises, 'rename').mockRejectedValueOnce(new Error('disk full'));
    try {
      await expect(record()).rejects.toMatchObject({
        code: 'ESCALATION_REFUSED', message: expect.stringContaining('disk full'),
        details: {
          decision: { ordinal: count, event_id: null, recommended: count >= 2 ? 're-scope' : 'manual-intervention' },
          observed_escalation: { event_id: null, ordinal: null, persisted: false },
          persistence: { event_persisted: false, accepted_persisted: false, grant_consumed: false },
        },
      });
    } finally { spy.mockRestore(); }
    expect(vol.readFileSync(PATH, 'utf8')).toBe(before);
    await record();
    expect(vol.readFileSync(PATH, 'utf8')).not.toBe(before);
  });
});


it('R330-reviewer: full-plan candidate discovery changes are causal inputs', async () => {
  seed();
  vol.writeFileSync(PATH, METADATA.replace('scale: standard', 'scale: full'));
  vol.writeFileSync('/repo/.prospec.yaml', 'version: "2.3.0"\nproject:\n  name: fixture\nworkflow:\n  max_station_retries: 1\n');
  const dir = '/repo/.prospec/changes/add-widget';
  vol.mkdirSync(dir + '/candidates');
  for (const id of ['option-a', 'option-b', 'option-c']) vol.writeFileSync(`${dir}/candidates/${id}.json`, JSON.stringify({ id, title: id, overview: 'o', trade_offs: { pros: [], cons: [], blast_radius: 'b' } }));
  const reportPath = '/repo/report.json';
  const record = () => execute({ cwd: CWD, change: 'add-widget', verifierReport: { skill: 'prospec-plan', path: reportPath } });
  for (const evidence of ['first', 'second']) {
    vol.writeFileSync(reportPath, JSON.stringify({ verdict: 'FLAWS', evidence, warnings: [], dimensions: Object.fromEntries(
      ['project_layering', 'blast_radius', 'state_safety', 'delta_spec', 'reuse'].map(key => [key, { result: 'FLAWS', rationale: evidence }]),
    ) }));
    await record();
  }
  const before = vol.readFileSync(PATH, 'utf8');
  const { readCandidateFiles } = await import('../../../src/lib/plan-candidates.js');
  const { checkCandidateSet } = await import('../../../src/lib/artifact-validators.js');
  const initialSet = readCandidateFiles(dir);
  expect(checkCandidateSet(initialSet.candidates, initialSet.decision).ok).toBe(true);
  vol.writeFileSync(`${dir}/candidates/option-d.json`, JSON.stringify({ id: 'option-d' }));
  const changedSet = readCandidateFiles(dir);
  expect(changedSet.candidates).toHaveLength(4);
  expect(checkCandidateSet(changedSet.candidates, changedSet.decision).ok).toBe(false);
  await expect(record()).rejects.toMatchObject({ code: 'ESCALATION_REFUSED' });
  expect(vol.readFileSync(PATH, 'utf8')).toBe(before);
});

it.each(['add', 'remove'] as const)('refuses candidate directory %s between attempt capture and the write fence', async (mutation) => {
  seed();
  vol.writeFileSync(PATH, METADATA.replace('scale: standard', 'scale: full'));
  const dir = '/repo/.prospec/changes/add-widget/candidates';
  vol.mkdirSync(dir);
  vol.writeFileSync(`${dir}/option-d.json`, '{}');
  const report = '/repo/tasks.json';
  vol.writeFileSync(report, JSON.stringify({ verdict: 'FLAWS', evidence: 'missing coverage', warnings: [], dimensions: Object.fromEntries(
    ['bidirectional_coverage', 'dag_topological_order', 'tdd_module_closure', 'task_sizing_schema']
      .map(key => [key, { result: 'FLAWS', rationale: 'gap' }]),
  ) }));
  const before = vol.readFileSync(PATH, 'utf8');
  const read = candidateReader.readCandidateFiles;
  const spy = vi.spyOn(candidateReader, 'readCandidateFiles').mockImplementationOnce(changeDir => {
    const captured = read(changeDir);
    if (mutation === 'add') vol.writeFileSync(`${dir}/option-e.json`, '{}');
    else vol.unlinkSync(`${dir}/option-d.json`);
    return captured;
  });
  try {
    await expect(execute({ cwd: CWD, change: 'add-widget', verifierReport: { skill: 'prospec-tasks', path: report } }))
      .rejects.toThrow('Planning inputs changed before recording');
    expect(vol.readFileSync(PATH, 'utf8')).toBe(before);
  } finally { spy.mockRestore(); }
});

describe('sign-off publication boundaries', () => {
  const DIR = '/repo/.prospec/changes/add-widget';
  const DECISION = `${DIR}/candidates/decision.json`;
  const REPORT = '/repo/verifier.json';
  const CONFIG = '/repo/.prospec.yaml';
  const PLAN = '# Current plan\n';
  const DELTA = '# Current delta\n';

  function writeReport(skill: 'prospec-plan' | 'prospec-tasks', evidence: string, verdict = 'FLAWS', direction?: object): void {
    const dimensions = skill === 'prospec-plan'
      ? ['project_layering', 'blast_radius', 'state_safety', 'delta_spec', 'reuse']
      : ['bidirectional_coverage', 'dag_topological_order', 'tdd_module_closure', 'task_sizing_schema'];
    vol.writeFileSync(REPORT, JSON.stringify({
      verdict, evidence, warnings: [], direction,
      dimensions: Object.fromEntries(dimensions.map(name => [name, { result: verdict, rationale: evidence }])),
    }));
  }

  function seedSignoff(scale: 'standard' | 'full' = 'full'): void {
    vol.fromJSON({
      [PATH]: `name: add-widget\ncreated_at: 2026-07-13T09:51:00.000Z\nstatus: plan\nscale: ${scale}\nquality_log:\n  - skill: prospec-plan\n    date: 2026-09-24\n    result: PASS\n    warnings: []\n    verifier_verdict: PASS\n    audited_plan_digest: ${planVersionDigest(PLAN, DELTA)}\n${scale === 'full' ? '    audited_option: option-a\n' : ''}`,
      [CONFIG]: 'version: "2.3.0"\nproject:\n  name: fixture\n',
      [`${DIR}/plan.md`]: PLAN,
      [`${DIR}/delta-spec.md`]: DELTA,
    });
    if (scale === 'full') {
      vol.mkdirSync(`${DIR}/candidates`);
      for (const id of ['option-a', 'option-b']) {
        vol.writeFileSync(`${DIR}/candidates/${id}.json`, JSON.stringify({
          id, title: id, overview: 'original', trade_offs: { pros: [], cons: [], blast_radius: 'bounded' },
        }));
      }
      vol.writeFileSync(DECISION, JSON.stringify({
        recommended_option: 'option-a', graded_by: 'in-session', rationale: 'fixture',
        evaluation_matrix: ['blast_radius_complexity', 'constitution_layering', 'extensibility_simplicity']
          .map(dimension => ({ dimension, winner: 'option-a', score_rationale: 'fixture' })),
      }));
    }
  }

  const sign = (option = 'option-a') => execute({
    cwd: CWD, change: 'add-widget', quiet: true,
    signoff: { skill: 'prospec-plan', option },
  });
  const record = (skill: 'prospec-plan' | 'prospec-tasks' = 'prospec-plan') => execute({
    cwd: CWD, change: 'add-widget', quiet: true, verifierReport: { skill, path: REPORT },
  });
  const ledger = () => readChangeMetadata(PATH, 'add-widget').metadata.quality_log ?? [];
  const decisionOnDisk = () => JSON.parse(vol.readFileSync(DECISION, 'utf8') as string) as { graded_by: string };

  describe('direction-bound audits', () => {
    const pause = (scale: 'standard' | 'full' = 'full') => {
      seedSignoff(scale);
      vol.appendFileSync(CONFIG, 'workflow: { pause_at: [plan] }\n');
    };
    const publish = (direction?: object, { verdict = 'PASS', evidence = 'audit' } = {}) => {
      writeReport('prospec-plan', evidence, verdict, direction);
      return record();
    };
    const choose = async (select = 'option-b', newDecision = false) => {
      const opts = { cwd: CWD, change: 'add-widget' };
      const { requestId } = await authorize({ ...opts, request: 'Retain compatibility', newDecision });
      await authorize({ ...opts, select, requestId, note: select });
      return { request_id: requestId, selected_option: select, plan_sha256: sha256(PLAN), delta_sha256: sha256(DELTA), mandatory: [] };
    };
    const summary = async () => (await generateSummary(DIR, 'add-widget', '2026-01-01', 3)).content;

    const setStatus = (status: string) =>
      vol.writeFileSync(PATH, String(vol.readFileSync(PATH, 'utf8')).replace('status: plan', 'status: ' + status));

    const proposal = '### US-1: Widget [P1]\n**Acceptance Scenarios:**\n- WHEN saved, THEN show the widget.';
    it('allows a scope audit after an approved implementation amendment', async () => {
      pause();
      const opts = { cwd: CWD, name: 'add-widget' };
      vol.appendFileSync(PATH, 'acceptance: { version: 1, revisions: [] }\n');
      vol.writeFileSync(`${DIR}/proposal.md`, proposal);
      const { digest } = await acceptance({ ...opts, mode: 'freeze' });
      const direction = await choose();
      await publish(direction);
      setStatus('tasks');
      vol.writeFileSync(`${DIR}/proposal.md`, proposal.replace('widget.', 'widget and title.'));
      await acceptance({ ...opts, mode: 'amend', expectedDigest: digest, reason: 'Include title' });
      vol.writeFileSync(`${DIR}/plan.md`, 'Show title');
      await expect(sign('option-b')).rejects.toThrow();
      await publish({ ...direction, plan_sha256: sha256('Show title') });
      await sign('option-b');
      expect(await summary()).toContain('Plan Decision**: option-b (graded_by: human)');
    });

    it('blocks premature plan reports and signatures at story', async () => {
      pause();
      setStatus('story');
      await expect(publish()).rejects.toThrow(/plan/);
      await expect(sign()).rejects.toThrow(/plan/);
      expect(ledger()).toHaveLength(1);
    });

    it('signs an authorized single plan without consulting candidate files', async () => {
      pause('standard');
      await publish(await choose('plan'));
      setStatus('tasks');
      vol.mkdirSync(`${DIR}/candidates`);
      vol.writeFileSync(DECISION, 'unrelated');
      const read = vi.spyOn(candidateReader, 'readCandidateFiles');
      try {
        await sign('plan');
        expect(read).not.toHaveBeenCalled();
      } finally { read.mockRestore(); }
    });

    it('rejects both a new audit and a version signature before a required choice', async () => {
      pause();
      const bytes = vol.readFileSync(PATH, 'utf8');
      await expect(publish()).rejects.toThrow(/direction/);
      await expect(sign()).rejects.toThrow(/direction/);
      expect(vol.readFileSync(PATH, 'utf8')).toBe(bytes);
    });

    it('rejects unattached evidence without a pause', async () => {
      seedSignoff();
      const evidence = { request_id: 'missing', selected_option: 'option-a', plan_sha256: sha256(PLAN), delta_sha256: sha256(DELTA), mandatory: [] };
      await expect(publish(evidence)).rejects.toThrow(/direction/);
      expect(ledger()).toHaveLength(1);
    });

    it.each(['audit', 'signature'])('rechecks a newly enabled pause before committing a %s', async operation => {
      seedSignoff('standard');
      const write = fsUtils.atomicWrite;
      const spy = vi.spyOn(fsUtils, 'atomicWrite').mockImplementationOnce(async (...args) => {
        vi.stubEnv('PROSPEC_PAUSE_AT', 'plan');
        return write(...args);
      });
      try {
        await expect(operation === 'audit' ? publish() : sign('plan')).rejects.toMatchObject({
          cause: { name: 'MetadataWriteError', details: { metadata_published: false } },
        });
        expect(spy).toHaveBeenCalled();
        expect(ledger()).toHaveLength(1);
      } finally {
        spy.mockRestore();
        vi.unstubAllEnvs();
      }
    });

    it('rechecks on-demand standard candidates inside the metadata claim', async () => {
      pause();
      vol.writeFileSync(PATH, String(vol.readFileSync(PATH, 'utf8')).replace('scale: full', 'scale: standard'));
      const direction = await choose();
      const write = fsUtils.atomicWrite;
      const spy = vi.spyOn(fsUtils, 'atomicWrite').mockImplementationOnce(async (...args) => {
        vol.writeFileSync(DECISION, '{}');
        return write(...args);
      });
      try {
        await expect(publish(direction)).rejects.toMatchObject({ details: { persistence: { accepted_persisted: false } } });
        expect(spy).toHaveBeenCalled();
        expect(ledger()).toHaveLength(1);
      } finally { spy.mockRestore(); }
    });

    it('binds reports and archive summaries across re-selection and a late first freeze', async () => {
      pause();
      const first = await choose();
      await expect(publish()).rejects.toThrow(/direction/);
      await expect(publish({ ...first, selected_option: 'option-a' })).rejects.toThrow(/direction/);
      await expect(publish({ ...first, plan_sha256: sha256('old') })).rejects.toThrow(/direction/);
      await expect(publish({ ...first, delta_sha256: sha256('old') })).rejects.toThrow(/direction/);
      const base = await publish(first);
      expect(ledger().at(-1)).toMatchObject({ direction: first, audited_option: 'option-b' });
      expect(await summary()).toContain('Plan Decision**: option-b (graded_by: human)');
      expect(await publish(first)).toMatchObject({ replay: true });
      await choose('option-a', true);
      const next = await choose('option-b', true);
      expect(await summary()).not.toContain('Plan Decision');
      const count = ledger().length;
      expect(await publish(first)).toMatchObject({ replay: true });
      expect(ledger()).toHaveLength(count);
      await expect(publish(first, { evidence: 'changed' })).rejects.toThrow(/direction/);
      expect((await publish(next)).entry.attempt_id).not.toBe(base.entry.attempt_id);
      expect(decisionOnDisk().graded_by).toBe('in-session');
      await expect(sign('option-b')).rejects.toThrow(/direction/);
      setStatus('tasks');
      vol.writeFileSync(`${DIR}/proposal.md`, proposal);
      await acceptance({ cwd: CWD, name: 'add-widget', mode: 'freeze' });
      await publish(next, { evidence: 'follow-up' });
      await expect(sign('option-a')).rejects.toThrow();
      await sign('option-b');
      expect(await summary()).toContain('Plan Decision**: option-b (graded_by: human)');
    });

    it.each([
      ['verifier_kind', undefined],
      ['attempt_id', 'other'],
      ['accepted', undefined],
      ['accepted.request_id', 'other'],
      ['result', 'FAIL'],
      ['audited_plan_digest', undefined],
      ['direction.request_id', 'other'],
      ['direction.selected_option', 'option-b'],
    ] as const)('rejects an ineligible confirmation base (%s) without writing', async (field, value) => {
      pause('standard');
      const direction = await choose('plan');
      const item = 'Correct the dependency';
      const { entry } = await publish({ ...direction, mandatory: [item] }, { verdict: 'WARN' });
      vol.writeFileSync(REPORT, JSON.stringify({
        kind: 'confirmation', base_attempt_id: entry.attempt_id, direction,
        plan_sha256: direction.plan_sha256, delta_sha256: direction.delta_sha256,
        fixes: [{ item, fixed: true }], diff_check: 'Checked edits', spec_check: 'Clause holds',
        evidence: 'Checked dependency', verdict: 'PASS',
      }));
      const { doc, metadata } = readChangeMetadata(PATH, 'add-widget');
      const base = metadata.quality_log!.length - 1;
      const key = ['quality_log', base, ...field.split('.')];
      expect(doc.getIn(['quality_log', base, 'attempt_id'])).toBe(entry.attempt_id);
      const original = doc.toString();
      if (value === undefined) expect(doc.deleteIn(key)).toBe(true);
      else doc.setIn(key, value);
      const invalid = doc.toString();
      expect(invalid).not.toBe(original);
      vol.writeFileSync(PATH, invalid);
      await expect(record()).rejects.toThrow(/Confirmation requires mandatory corrections|Plan confirmation requires a current accepted audit/);
      expect(vol.readFileSync(PATH, 'utf8')).toBe(invalid);
      vol.writeFileSync(PATH, original);
      await expect(record()).resolves.toMatchObject({ entry: { verifier_kind: 'confirmation', result: 'PASS' } });
    });

    it('checks only the preceding report under the same authorization, binding decisions to that attempt', async () => {
      pause('standard');
      const direction = await choose('plan');
      const { entry } = await publish({ ...direction, mandatory: ['first'] }, { verdict: 'WARN' });
      expect(entry.audited_option).toBeUndefined();
      expect(await summary()).not.toContain('Plan Decision');
      const confirm = (base: string, items: string[], mandatory: string[], decision = {}, auth = direction) => {
        vol.writeFileSync(REPORT, JSON.stringify({
          kind: 'confirmation', base_attempt_id: base, plan_sha256: auth.plan_sha256, delta_sha256: auth.delta_sha256,
          fixes: items.map(item => ({ item, fixed: true })), direction: { ...auth, mandatory },
          diff_check: 'Checked against base', spec_check: 'Edited clauses hold', evidence: 'Checked fixes', verdict: mandatory.length ? 'WARN' : 'PASS',
        }));
        return execute({ cwd: CWD, change: 'add-widget', verifierReport: { skill: 'prospec-plan', path: REPORT, ...decision } });
      };
      const first = entry.attempt_id!;
      await expect(confirm(first, ['unrelated'], [])).rejects.toThrow(/mandatory/);
      const held = await confirm(first, ['first'], ['second']);
      const prior = held.entry.attempt_id!;
      expect(held.confirmation).toEqual({ attemptId: prior, halted: true, count: 1, limit: 1, mandatory: ['second'] });
      const decision = { resolveAttempt: prior, resolution: 'Correct the second item' };
      const before = vol.readFileSync(PATH, 'utf8');
      for (const invalid of [{}, { ...decision, resolveAttempt: first }, { ...decision, resolution: ' ' }]) {
        await expect(confirm(prior, ['second'], [], invalid)).rejects.toThrow(/resolution/);
      }
      await expect(confirm(first, ['second'], [], decision)).rejects.toThrow(PrerequisiteError);
      await expect(confirm(prior, ['first', 'second'], [], decision)).rejects.toThrow(/mandatory/);
      await expect(publish(direction, { evidence: 'replacement' })).rejects.toThrow(/resolution/);
      expect(vol.readFileSync(PATH, 'utf8')).toBe(before);
      const resolved = await confirm(prior, ['second'], [], decision);
      expect(resolved.entry.verifier_resolution).toEqual({ attempt_id: prior, reason: decision.resolution });
      expect(resolved.confirmation).toBeUndefined();
      expect(await confirm(prior, ['second'], [], decision)).toMatchObject({ replay: true, entry: resolved.entry });
      await expect(confirm(prior, ['second'], [], { ...decision, resolution: 'changed' })).rejects.toThrow(/resolution/);
      expect(await summary()).toContain('Plan Decision**: plan (graded_by: human)');
      const next = await choose('plan', true);
      await expect(confirm(prior, ['second'], [], {}, next)).rejects.toThrow(/full audit/);
    });
  });

  it('preserves a real verifier FAIL accepted after decision publication and refuses the stale sign-off', async () => {
    seedSignoff();
    writeReport('prospec-plan', 'concurrent verifier failure');
    const rename = fs.promises.rename;
    let injected = false;
    let concurrentAccepted = false;
    let concurrentBytes: string | undefined;
    const spy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
      await rename(from, to);
      if (String(to) === DECISION && !injected) {
        injected = true;
        const result = await record();
        concurrentAccepted = result.entry.verifier_verdict === 'FLAWS';
        concurrentBytes = vol.readFileSync(PATH, 'utf8') as string;
      }
    });
    try {
      await expect(sign()).rejects.toMatchObject({
        name: 'SignoffWriteError',
        details: { decision_published: true, metadata_recorded: false },
      });
      expect(concurrentAccepted).toBe(true);
      expect(vol.readFileSync(PATH, 'utf8')).toBe(concurrentBytes);
      expect(ledger().at(-1)?.verifier_verdict).toBe('FLAWS');
      expect(ledger().some(entry => entry.signoff_option !== undefined)).toBe(false);
      expect(decisionOnDisk().graded_by).toBe('human');
    } finally { spy.mockRestore(); }
  });

  it('refuses the competing verifier during claimed metadata staging without reporting it accepted', async () => {
    seedSignoff();
    writeReport('prospec-plan', 'competing verifier failure');
    const write = fs.promises.writeFile;
    let injected = false;
    let concurrentAccepted = false;
    let concurrentError: unknown;
    const spy = vi.spyOn(fs.promises, 'writeFile').mockImplementation(async (file, data, options) => {
      await write(file, data, options);
      if (String(file).startsWith(`${PATH}.tmp.`) && !injected) {
        injected = true;
        try { await record(); concurrentAccepted = true; } catch (error) { concurrentError = error; }
      }
    });
    try {
      const result = await sign();
      expect(result.entry.signoff_option).toBe('option-a');
      expect(injected).toBe(true);
      expect(concurrentAccepted).toBe(false);
      expect(concurrentError).toMatchObject({
        code: 'ESCALATION_REFUSED',
        details: { persistence: { accepted_persisted: false } },
        cause: { name: 'MetadataWriteError', details: { metadata_published: false } },
      });
      expect(ledger().some(entry => entry.verifier_verdict === 'FLAWS')).toBe(false);
      expect(ledger().at(-1)?.signoff_option).toBe('option-a');
    } finally { spy.mockRestore(); }
  });

  it.each(['metadata', 'plan', 'delta', 'config', 'candidate', 'decision'] as const)(
    'refuses changed %s inputs after decision publication and preserves their new bytes', async (mutation) => {
      seedSignoff();
      const metadataBefore = vol.readFileSync(PATH, 'utf8');
      const changedPath = mutation === 'plan' ? `${DIR}/plan.md`
        : mutation === 'delta' ? `${DIR}/delta-spec.md`
          : mutation === 'config' ? CONFIG
            : mutation === 'candidate' ? `${DIR}/candidates/option-a.json` : DECISION;
      let changedBytes: string | undefined;
      const rename = fs.promises.rename;
      let injected = false;
      const spy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
        await rename(from, to);
        if (String(to) !== DECISION || injected) return;
        injected = true;
        if (mutation === 'metadata') {
          await execute({ cwd: CWD, change: 'add-widget', quiet: true, entry: {
            skill: 'prospec-tasks', result: 'WARN', warnings: ['concurrently recorded note'],
          } });
          changedBytes = vol.readFileSync(PATH, 'utf8') as string;
        } else {
          changedBytes = mutation === 'candidate'
            ? String(vol.readFileSync(changedPath, 'utf8')).replace('original', 'revised')
            : mutation === 'decision'
              ? String(vol.readFileSync(changedPath, 'utf8')).replace('fixture', 'revised decision')
              : `${vol.readFileSync(changedPath, 'utf8')}\nchanged after validation\n`;
          vol.writeFileSync(changedPath, changedBytes);
        }
      });
      try {
        await expect(sign()).rejects.toMatchObject({
          name: 'SignoffWriteError', details: { decision_published: true, metadata_recorded: false },
        });
        expect(injected).toBe(true);
        expect(vol.readFileSync(mutation === 'metadata' ? PATH : changedPath, 'utf8')).toBe(changedBytes);
        if (mutation !== 'metadata') expect(vol.readFileSync(PATH, 'utf8')).toBe(metadataBefore);
        expect(ledger().some(entry => entry.signoff_option !== undefined)).toBe(false);
      } finally { spy.mockRestore(); }
    },
  );

  it('rechecks the standard plan after staging and before metadata rename', async () => {
    seedSignoff('standard');
    const before = vol.readFileSync(PATH, 'utf8');
    const write = fs.promises.writeFile;
    let injected = false;
    const spy = vi.spyOn(fs.promises, 'writeFile').mockImplementation(async (file, data, options) => {
      await write(file, data, options);
      if (String(file).startsWith(`${PATH}.tmp.`) && !injected) {
        injected = true;
        vol.writeFileSync(`${DIR}/plan.md`, '# Changed while metadata staged\n');
      }
    });
    try {
      await expect(sign('plan')).rejects.toMatchObject({
        name: 'SignoffWriteError', details: { decision_published: false, metadata_recorded: false },
      });
      expect(injected).toBe(true);
      expect(vol.readFileSync(PATH, 'utf8')).toBe(before);
      expect(vol.readFileSync(`${DIR}/plan.md`, 'utf8')).toContain('Changed while metadata staged');
      expect(vol.existsSync(`${DIR}/candidates`)).toBe(false);
    } finally { spy.mockRestore(); }
  });

  it('reports the published decision when metadata rename fails', async () => {
    seedSignoff();
    const before = vol.readFileSync(PATH, 'utf8');
    const rename = fs.promises.rename;
    const spy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
      if (String(to) === PATH) throw new Error('controlled metadata rename failure');
      await rename(from, to);
    });
    try {
      await expect(sign()).rejects.toMatchObject({
        name: 'SignoffWriteError',
        details: { metadataPath: PATH, decisionPath: DECISION, decision_published: true, metadata_recorded: false },
        cause: { name: 'MetadataWriteError', details: { metadata_published: false } },
      });
      expect(vol.readFileSync(PATH, 'utf8')).toBe(before);
      expect(decisionOnDisk().graded_by).toBe('human');
    } finally { spy.mockRestore(); }
  });

  it('reports both publications when claim cleanup fails after metadata rename', async () => {
    seedSignoff();
    const remove = fs.promises.rmdir;
    const spy = vi.spyOn(fs.promises, 'rmdir').mockImplementation(async dir => {
      if (String(dir).endsWith('.metadata.yaml.write-claim')) throw new Error('controlled claim cleanup failure');
      await remove(dir);
    });
    try {
      await expect(sign()).rejects.toMatchObject({
        name: 'SignoffWriteError',
        details: { decision_published: true, metadata_recorded: true },
        cause: { name: 'MetadataWriteError', details: { metadata_published: true } },
      });
      expect(ledger().at(-1)?.signoff_option).toBe('option-a');
      expect(decisionOnDisk().graded_by).toBe('human');
    } finally { spy.mockRestore(); }
  });

  it.each(['prospec-plan', 'prospec-tasks'] as const)(
    '%s preserves accepted event and grant consumption when publication succeeds but cleanup fails', async skill => {
      seed();
      vol.writeFileSync(CONFIG, 'version: "2.3.0"\nproject:\n  name: fixture\nworkflow:\n  max_station_retries: 1\n');
      for (const evidence of ['first failed attempt', 'second failed attempt']) {
        writeReport(skill, evidence);
        await record(skill);
      }
      await execute({ cwd: CWD, change: 'add-widget', quiet: true, entry: {
        skill, result: 'WARN', warnings: ['Manual override: inspect the revised plan once'],
      } });
      writeReport(skill, 'third failed attempt');
      const remove = fs.promises.rmdir;
      const spy = vi.spyOn(fs.promises, 'rmdir').mockImplementation(async dir => {
        if (String(dir).endsWith('.metadata.yaml.write-claim')) throw new Error('controlled claim cleanup failure');
        await remove(dir);
      });
      try {
        await expect(record(skill)).rejects.toMatchObject({
          code: 'ESCALATION_REFUSED',
          details: { persistence: { accepted_persisted: true, event_persisted: true, grant_consumed: true } },
          cause: { name: 'MetadataWriteError', details: { metadata_published: true } },
        });
        const entries = ledger();
        const accepted = entries.filter(entry => entry.skill === skill && entry.verifier_verdict !== undefined).at(-1);
        expect(accepted?.verifier_verdict).toBe('FLAWS');
        expect(accepted?.attempt_id).toEqual(expect.any(String));
        expect(accepted?.accepted?.request_id).toBe(accepted?.attempt_id);
        expect(entries.some(entry => entry.escalation?.kind === 'consume'
          && entry.escalation.attempt_id === accepted?.attempt_id)).toBe(true);
        expect(entries.some(entry => entry.escalation?.kind === 'trigger'
          && entry.escalation.event_id === `retry:${accepted?.attempt_id}`)).toBe(true);
      } finally { spy.mockRestore(); }
    },
  );
});
