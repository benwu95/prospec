import { describe, it, expect, vi, beforeEach } from 'vitest';
import { vol } from 'memfs';
import { execute } from '../../../src/services/archive.service.js';


vi.mock('node:fs', async () => {
  const memfs = await import('memfs');
  return { ...memfs.fs, default: memfs.fs };
});
vi.mock('node:child_process', async (importOriginal) =>
  (await import('../../helpers/no-child-process.js')).withoutSpawns(await importOriginal<typeof import('node:child_process')>()));

const live = vi.hoisted(() => ({ report: {} as unknown, recheck: true, unavailable: false, mutateConfig: false }));
vi.mock('../../../src/lib/drift-assessment.js', () => ({
  assessCurrentDrift: vi.fn(async () => {
    if (live.mutateConfig) vol.writeFileSync('/repo/.prospec.yaml', 'version: "1.0"\nproject:\n  name: changed\n');
    if (live.unavailable) throw new Error('cannot collect current inputs');
    return { report: live.report, snapshot: { digest: 'current', clean: true }, recheck: () => live.recheck };
  }),
}));

const CWD = '/repo';
const CHANGE = 'add-widget';
const META = `/repo/.prospec/changes/${CHANGE}/metadata.yaml`;

beforeEach(() => {
  vol.reset();
  live.recheck = true; live.unavailable = false; live.mutateConfig = false;
});

function report(
  checks: Record<string, 'pass' | 'warn' | 'fail' | 'skipped'> = {},
  digest?: string,
): string {
  const findings: Array<Record<string, unknown>> = [];
  const list = Object.entries({ 'task-completion': 'pass', 'metadata-completeness': 'pass', 'review-provenance': 'pass', 'test-provenance': 'pass', 'delta-spec-provenance': 'pass', ...checks }).map(([id, status]) => {
    if (status === 'fail') findings.push({ check: id, severity: 'fail', source_path: `.prospec/changes/${CHANGE}/metadata.yaml`, detail: `${id} fails` });
    return status === 'skipped' ? { id, status, reason: 'x', subjects: [CHANGE] } : { id, status, subjects: [CHANGE] };
  });
  return JSON.stringify({
    version: 1,
    generated_at: '2026-08-29T00:00:00.000Z',
    ...(digest !== undefined ? { change_digest: digest } : {}),
    structural: {
      checks: list.length > 0 ? list : [{ id: 'req-references', status: 'pass' }],
      findings,
    },
    semantic: { status: 'not-checked' },
    summary: { fail_count: 0, warn_count: 0, skipped_count: 0 },
  });
}

/** A verified change + optional report / module-map. dryRun keeps it write-free. */
function seed(opts: {
  reportJson?: string | null;
  moduleMap?: string;
  scale?: string;
} = {}): void {
  const files: Record<string, string> = {
    [META]: `name: ${CHANGE}\ncreated_at: 2026-07-01T00:00:00.000Z\nstatus: verified\nscale: ${opts.scale ?? 'standard'}\nrelated_modules: [lib]\n`,
    [`/repo/.prospec/changes/${CHANGE}/delta-spec.md`]:
      '# Delta\n\n## ADDED\n\n### REQ-LIB-001: x\n\n**Feature:** alpha\n**Story:** US-1\n\n**Description:**\nd.\n\n---\n',
  };
  if (opts.reportJson !== null) files['/repo/prospec-report.json'] = opts.reportJson ?? report();
  if (opts.moduleMap !== undefined) files['/repo/prospec/ai-knowledge/module-map.yaml'] = opts.moduleMap;
  vol.fromJSON(files);
  live.report = JSON.parse(opts.reportJson ?? report());
}

const run = () => execute({ cwd: CWD, names: [CHANGE], dryRun: true });

describe('archive Entry Gate (mechanized)', () => {
  it('archives (plans, in dry-run) when the report passes and Knowledge is synced', async () => {
    seed();
    const result = await run();
    expect(result.refused).toEqual([]);
    expect(result.planned.length).toBeGreaterThan(0);
  });

  it.each([false, true])('refuses legacy unspecified scope with a public correction remedy (delta present %s)', async (hasDelta) => {
    seed();
    const metadata = String(vol.readFileSync(META, 'utf8')).replace('related_modules: [lib]\n', '');
    vol.writeFileSync(META, metadata);
    if (!hasDelta) vol.unlinkSync(`/repo/.prospec/changes/${CHANGE}/delta-spec.md`);
    const result = await run();
    expect(result.archived).toEqual([]);
    expect(result.planned).toEqual([]);
    expect(result.refused).toHaveLength(1);
    expect(result.refused[0]!.reason).toContain('KNOWLEDGE_INPUT_INVALID');
    expect(result.refused[0]!.reason).toContain('scope is unspecified');
    expect(result.refused[0]!.reason).toContain(`prospec change related-modules <module...> --change ${CHANGE}`);
    expect(result.refused[0]!.reason).toContain(`prospec change related-modules --no-related-modules --change ${CHANGE}`);
    expect(vol.readFileSync(META, 'utf8')).toBe(metadata);
  });

  it.each(['B', 'C', 'D'])('retains the grade %s refusal over a later ungraded note and waiver', async grade => {
    seed();
    vol.appendFileSync(META, `quality_log:
  - { skill: prospec-verify, date: 2026-07-01, result: WARN, warnings: [], grade: ${grade} }
  - { skill: prospec-verify, date: 2026-07-02, result: PASS, warnings: [] }
`);
    const before = vol.readFileSync(META);
    const result = await execute({ cwd: CWD, names: [CHANGE], dryRun: true, allowIncomplete: true });
    expect(result.refused[0]?.reason).toContain(`Latest grade ${grade}`);
    expect(result.planned).toEqual([]);
    expect(vol.readFileSync(META)).toEqual(before);
  });

  it('refuses padded legacy verification grades even with the waiver', async () => {
    seed();
    vol.appendFileSync(META, `quality_log:
  - { skill: prospec-verify, date: 2026-07-01, result: PASS, warnings: [], grade: A }
  - { skill: " prospec-verify ", date: 2026-07-02, result: FAIL, warnings: [], grade: C }
`);
    const before = vol.readFileSync(META);
    const result = await execute({ cwd: CWD, names: [CHANGE], allowIncomplete: true });
    expect(result.refused[0]?.reason).toContain('Latest grade C');
    expect(result.archived).toEqual([]);
    expect(vol.readFileSync(META)).toEqual(before);
  });

  it('a retry grant plus the completeness waiver cannot authorize archive', async () => {
    seed();
    vol.appendFileSync(META, `quality_log:
  - skill: prospec-escalation
    date: 2026-07-01
    result: WARN
    warnings: []
    escalation: { kind: trigger, event_id: e1, station: prospec-verify, trigger: station_retry_limit_exceeded }
  - skill: prospec-escalation
    date: 2026-07-02
    result: WARN
    warnings: []
    escalation: { kind: override, event_id: e1, station: prospec-verify, grant_id: g1, reason: retry }
`);
    const result = await execute({ cwd: CWD, names: [CHANGE], dryRun: true, allowIncomplete: true });
    expect(result.refused[0]?.reason).toContain('Pending escalation');
    expect(result.planned).toEqual([]);
  });

  it('refuses on metadata-completeness FAIL, naming it', async () => {
    seed({ reportJson: report({ 'metadata-completeness': 'fail' }) });
    const result = await run();
    expect(result.refused).toHaveLength(1);
    expect(result.refused[0]!.reason).toContain('metadata-completeness');
    expect(result.planned).toEqual([]);
  });

  it.each(['review-provenance', 'test-provenance', 'delta-spec-provenance'])(
    'refuses on %s FAIL',
    async (id) => {
      seed({ reportJson: report({ [id]: 'fail' }) });
      const result = await run();
      expect(result.refused).toHaveLength(1);
      expect(result.refused[0]!.reason).toContain(id);
    },
  );

  it('refuses when affected-module Knowledge is not synced', async () => {
    // module-map has the delta-spec's `lib` module but no last_verified → not synced
    seed({
      moduleMap: 'modules:\n  - name: lib\n    paths:\n      - src/lib\n    keywords: []\n',
    });
    const result = await run();
    expect(result.refused).toHaveLength(1);
    expect(result.refused[0]!.reason).toContain('Knowledge');
  });

  // #310 R1-5: a mistyped related_modules name gets its own reason and the correction command
  it('refuses a related_modules typo under KNOWLEDGE_INPUT_INVALID, naming the correction command', async () => {
    seed({
      moduleMap: 'modules:\n  - name: lib\n    paths: [src/lib]\n    keywords: []\n    last_verified: "2026-01-01T00:00:00Z"\n',
    });
    vol.fromJSON({
      [META]: `name: ${CHANGE}\ncreated_at: 2026-07-01T00:00:00.000Z\nstatus: verified\nscale: standard\nrelated_modules:\n  - lib\n  - lbi\n`,
      '/repo/prospec/ai-knowledge/modules/lib/README.md': '# lib\n',
    });
    const reason = (await run()).refused.map((r) => r.reason).join(' ');
    expect(reason).toContain('KNOWLEDGE_INPUT_INVALID');
    expect(reason).toContain('lbi');
    expect(reason).toContain(`prospec change related-modules <module...> --change ${CHANGE}`);
    expect(reason).not.toContain('KNOWLEDGE_UNSYNCED');
  });

  it('resolves a proven backfill feature slug through its Feature header instead of refusing it as unregistered', async () => {
    seed({
      moduleMap: 'modules:\n  - name: lib\n    paths: [src/lib]\n    keywords: []\n    last_verified: "2026-01-01T00:00:00Z"\n',
    });
    vol.fromJSON({
      [META]: `name: ${CHANGE}\ncreated_at: 2026-07-01T00:00:00.000Z\nstatus: verified\nscale: backfill\nrelated_modules:\n  - lib\n`,
      [`/repo/.prospec/changes/${CHANGE}/backfill-draft.md`]: '# draft\n',
      [`/repo/.prospec/changes/${CHANGE}/delta-spec.md`]:
        '# Delta\n\n## ADDED\n\n### REQ-USER-PROFILE-001: profile\n\n**Feature:** user-profile\n**Story:** US-1\n',
      '/repo/prospec/ai-knowledge/feature-map.yaml':
        'features:\n  - feature: user-profile\n    modules: [lib]\n    req_prefixes: []\n    status: active\n',
      '/repo/prospec/ai-knowledge/modules/lib/README.md': '# lib\n',
    });
    const result = await run();
    expect(result.refused.map((r) => r.reason).join(' ')).not.toContain('KNOWLEDGE_UNSYNCED');
  });

  it('checks delta-spec modules even when related_modules names another module (union)', async () => {
    seed({
      moduleMap:
        'modules:\n  - name: lib\n    paths: [src/lib]\n    keywords: []\n    last_verified: "2026-01-01T00:00:00Z"\n' +
        '  - name: services\n    paths: [src/services]\n    keywords: []\n',
    });
    vol.fromJSON({
      [META]: `name: ${CHANGE}\ncreated_at: 2026-07-01T00:00:00.000Z\nstatus: verified\nscale: standard\nrelated_modules:\n  - lib\n`,
      [`/repo/.prospec/changes/${CHANGE}/delta-spec.md`]:
        '# Delta\n\n## MODIFIED\n\n### REQ-SERVICES-001: x\n\n**Feature:** alpha\n**Story:** US-1\n',
      '/repo/prospec/ai-knowledge/modules/lib/README.md': '# lib\n',
      '/repo/prospec/ai-knowledge/modules/services/README.md': '# services\n',
    });
    const result = await run();
    expect(result.refused).toHaveLength(1);
    expect(result.refused[0]!.reason).toContain('KNOWLEDGE_UNSYNCED');
    expect(result.refused[0]!.reason).toContain('stale: services');
    expect(result.refused[0]!.reason).not.toContain('lib,');
  });

  it('refuses when inputs change after the current assessment', async () => {
    live.recheck = false;
    seed({ reportJson: report({}, 'OLD') });
    const result = await run();
    expect(result.refused).toHaveLength(1);
    expect(result.refused[0]!.reason).toContain('inputs changed');
  });

  it('refuses when current inputs cannot be collected', async () => {
    seed({ reportJson: null });
    live.unavailable = true;
    const result = await run();
    expect(result.refused).toHaveLength(1);
    expect(result.refused[0]!.reason).toContain('current assessment unavailable');
  });

  it('--allow-incomplete exempts completeness only', async () => {
    // completeness fails, but --allow-incomplete lets it through
    vol.reset();
    live.recheck = true; live.unavailable = false; live.mutateConfig = false;
    seed({ reportJson: report({ 'metadata-completeness': 'fail' }) });
    const allowed = await execute({ cwd: CWD, names: [CHANGE], dryRun: true, allowIncomplete: true });
    expect(allowed.refused).toEqual([]);
    expect(allowed.planned.length).toBeGreaterThan(0);

    // provenance still blocks even with the flag
    vol.reset();
    live.recheck = true; live.unavailable = false; live.mutateConfig = false;
    seed({ reportJson: report({ 'metadata-completeness': 'fail', 'review-provenance': 'fail' }) });
    const blocked = await execute({ cwd: CWD, names: [CHANGE], dryRun: true, allowIncomplete: true });
    expect(blocked.refused).toHaveLength(1);
    expect(blocked.refused[0]!.reason).toContain('review-provenance');
  });
});

it('refuses a config mutation between initial resolution and the current assessment', async () => {
  seed();
  live.mutateConfig = true;
  const result = await execute({ cwd: CWD, names: [CHANGE], dryRun: true });
  expect(result.refused).toEqual([expect.objectContaining({ reason: expect.stringContaining('configuration changed') })]);
});
