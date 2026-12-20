import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.mock('../../../src/lib/drift-assessment.js', () => ({
  assessCurrentDrift: vi.fn(async () => ({
    report: { structural: { checks: ['metadata-completeness', 'task-completion', 'review-provenance', 'test-provenance', 'delta-spec-provenance'].map((id) => ({ id, status: 'pass', subjects: ['feat-x', 'feat-y', 'feat-z'] })), findings: [] } },
    snapshot: { digest: 'fixture', clean: true }, recheck: () => true,
  })),
}));
import { mkdtempSync, renameSync, symlinkSync, realpathSync, mkdirSync, rmSync, writeFileSync, readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assessCurrentDrift } from '../../../src/lib/drift-assessment.js';
import * as transfer from '../../../src/lib/terminal-transfer.js';
import { execute } from '../../../src/services/archive.service.js';

vi.setConfig({ testTimeout: 90_000 });

// Dry-run must share execute()'s real write path (single flag, no parallel
// implementation), so these tests run on real temp dirs — renderTemplate and
// atomicWrite exercise the actual filesystem, like archive-feature-map tests.

let tmp: string;

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'archive-dry-run-')));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

function write(rel: string, content: string): void {
  const abs = path.join(tmp, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

// A fresh all-passing drift report so archive's mechanized Entry Gate lets the
// candidate through — these tests exercise dry-run mechanics, not the gate. Seeded
// as part of the fixture (before the zero-write snapshot), so it never reads as a
// write execute() performed.
const PASSING_REPORT = JSON.stringify({
  version: 1,
  generated_at: '2026-08-29T00:00:00.000Z',
  structural: { checks: [{ id: 'req-references', status: 'pass' }], findings: [] },
  semantic: { status: 'not-checked' },
  summary: { fail_count: 0, warn_count: 0, skipped_count: 0 },
});

function verifiedChangeFixture(name = 'feat-x'): void {
  write('.prospec.yaml', 'project:\n  name: test-project\npaths:\n  base_dir: prospec\n');
  write('prospec-report.json', PASSING_REPORT);
  // module-map carries last_verified + a README so the Entry Gate's knowledge-sync
  // check passes (git staleness is skipped — tmp is not a git repo).
  write(
    'prospec/ai-knowledge/module-map.yaml',
    'modules:\n  - name: lib\n    paths:\n      - src/lib\n    keywords: []\n    last_verified: 2026-07-01T00:00:00.000Z\n',
  );
  write('prospec/ai-knowledge/modules/lib/README.md', '# lib\n');
  write(
    `.prospec/changes/${name}/metadata.yaml`,
    `name: ${name}\ncreated_at: 2026-07-01T00:00:00.000Z\nstatus: verified\nscale: standard\nrelated_modules: [lib]\n`,
  );
  write(
    `.prospec/changes/${name}/proposal.md`,
    '# Proposal\n\n## User Story\n\nAs a dev, I want X, so that Y.\n',
  );
  write(
    `.prospec/changes/${name}/delta-spec.md`,
    '# Delta Spec\n\n## ADDED\n\n### REQ-LIB-001: New helper\n\n**Feature:** alpha\n**Story:** US-1\n\n**Description:**\nDetails.\n\n---\n',
  );
  write(`.prospec/changes/${name}/tasks.md`, '- [x] T1 do it ~5 lines\n');
}

/**
 * Recursive path → content snapshot for zero-write assertions. Directories are
 * recorded too (as `rel/` keys) — an ensureDir that creates an empty directory
 * is a filesystem write the snapshot must surface.
 */
function snapshotDir(root: string): Map<string, string> {
  const snapshot = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const abs = path.join(dir, entry);
      if (statSync(abs).isDirectory()) {
        snapshot.set(`${path.relative(root, abs)}${path.sep}`, '');
        walk(abs);
      } else {
        snapshot.set(path.relative(root, abs), readFileSync(abs, 'utf-8'));
      }
    }
  };
  walk(root);
  return snapshot;
}

describe('pending archive and named batches', () => {
  const preview = () => execute({ cwd: tmp, pending: true, dryRun: true });
  const delta = (name: string) => `.prospec/changes/${name}/delta-spec.md`;

  it('returns zero without creating directories and rejects unsafe combinations', async () => {
    const before = snapshotDir(tmp);
    expect((await preview()).batch).toMatchObject({ total: 0, blocked: 0, stale: 0, items: [] });
    for (const options of [{ dryRun: false }, { names: ['x'] }, { allowIncomplete: true }, { status: 'story' as const }]) {
      await expect(execute({ cwd: tmp, pending: true, dryRun: true, ...options })).rejects.toThrow(/pending/);
    }
    expect(snapshotDir(tmp)).toEqual(before);
  });

  it('holds every source of an overlap, including quick impact, and ignores fenced or unrelated references', async () => {
    for (const name of ['feat-x', 'feat-y', 'feat-z']) verifiedChangeFixture(name);
    rmSync(path.join(tmp, delta('feat-z')));
    write('.prospec/changes/feat-z/metadata.yaml', 'name: feat-z\ncreated_at: 2026-07-01\nstatus: verified\nscale: quick\nrelated_modules: [lib]\n');
    write('.prospec/changes/feat-z/proposal.md', '# Proposal\n## Spec Impact\n- MODIFIED REQ-LIB-001\n- ADDED REQ-CLI-API-123\n~~~\n- ADDED REQ-FAKE-123\n~~~\n<!--\n- MODIFIED REQ-EXAMPLE-002\n-->\n## Other\n- MODIFIED REQ-OTHER-001\n');
    const before = snapshotDir(tmp);
    const result = await preview();
    expect(result.batch).toMatchObject({ total: 3, blocked: 3, stale: 0 });
    expect(result.batch?.items.find(item => item.name === 'feat-z')?.requirements.map(r => r.reqId))
      .toEqual(['REQ-LIB-001', 'REQ-CLI-API-123']);
    expect(result.batch?.items.find(item => item.name === 'feat-x')?.requirements)
      .toMatchObject([{ feature: 'alpha', reqId: 'REQ-LIB-001' }]);
    for (const name of ['feat-x', 'feat-y', 'feat-z']) {
      expect(result.refused.find(item => item.name === name)?.reason).toMatch(/REQ-LIB-001.*feat-x.*feat-y.*feat-z/);
    }
    expect((await execute({ cwd: tmp, names: ['feat-x', 'feat-y'] })).archived).toEqual([]);
    expect(snapshotDir(tmp)).toEqual(before);
    expect((await execute({ cwd: tmp, names: ['feat-x'], dryRun: true })).batch).toBeUndefined();
  });

  it('continues independent work and retains published identities on a shared sync failure', async () => {
    for (const name of ['feat-x', 'feat-y', 'feat-z']) verifiedChangeFixture(name);
    write(delta('feat-z'), readFileSync(path.join(tmp, delta('feat-z')), 'utf8').replace('001', '002'));
    mkdirSync(path.join(tmp, 'prospec/specs/product.md'), { recursive: true });
    const result = await execute({ cwd: tmp, names: ['feat-x', 'feat-y', 'feat-z'] });
    expect(result.refused).toHaveLength(2);
    expect(result.archived.map(item => item.name)).toEqual(['feat-z']);
    expect(result.batch?.syncError).toMatch(/product.md/);
    const identity = result.archived[0]!.archiveIdentity;
    expect(readdirSync(path.join(tmp, '.prospec/archive'))).toContain(identity);
    expect(result.batch?.items.find(item => item.name === 'feat-z')).toMatchObject({ state: 'published', identity });
    expect(existsSync(path.join(tmp, delta('feat-x')))).toBe(true);
  });

  it('retains the original targets through execution when a later REQ is redirected', async () => {
    verifiedChangeFixture();
    verifiedChangeFixture('feat-y');
    const original = readFileSync(path.join(tmp, delta('feat-y')), 'utf8');
    write(delta('feat-y'), original.replace('001', '002'));
    const assess = vi.mocked(assessCurrentDrift);
    const normal = assess.getMockImplementation()!;
    assess.mockImplementationOnce(normal).mockImplementationOnce(async cwd => {
      write(delta('feat-y'), original);
      return normal(cwd);
    });
    const result = await execute({ cwd: tmp, names: ['feat-x', 'feat-y'] });
    expect(result.archived.map(item => item.name)).toEqual(['feat-x']);
    expect(result.refused[0]?.reason).toMatch(/targets changed/);
    expect(result.batch?.items.find(item => item.name === 'feat-y')?.changed).toBe(true);
    expect(existsSync(path.join(tmp, delta('feat-y')))).toBe(true);
  });

  it('counts only declared quick targets, including emphasized IDs in either declaration order', async () => {
    for (const name of ['feat-x', 'feat-y', 'feat-z']) {
      verifiedChangeFixture(name);
      rmSync(path.join(tmp, delta(name)));
      write(`.prospec/changes/${name}/metadata.yaml`, `name: ${name}\ncreated_at: 2026-07-01\nstatus: verified\nscale: quick\nrelated_modules: [lib]\n`);
    }
    write('.prospec/changes/feat-x/proposal.md', '## Spec Impact\n- MODIFIED REQ-A-1\n- MODIFIED _REQ-A-2_\n- No change to REQ-A-3\n- Do not modify REQ-A-3\n- MODIFIED [REQ-A-4](#details)\n- REQ-A-5 + MODIFIED\n- `REQ-A-6`（MODIFIED，Feature: alpha）\n');
    write('.prospec/changes/feat-y/proposal.md', '## Spec Impact\n- **REQ-A-2** — MODIFIED：see REQ-A-3\n- MODIFIED REQ-A-4,REQ-A-5\n');
    write('.prospec/changes/feat-z/proposal.md', '## Spec Impact\n- ADDED REQ-A-3\n');
    const result = await preview();
    expect(result.refused.map(item => item.name), JSON.stringify(result.refused)).toEqual(['feat-x', 'feat-y']);
    for (const item of result.refused) {
      for (const id of ['REQ-A-2', 'REQ-A-4', 'REQ-A-5']) expect(item.reason).toContain(id);
    }
    expect(result.batch?.items.map(item => item.requirements.map(target => target.reqId)))
      .toEqual([['REQ-A-1', 'REQ-A-2', 'REQ-A-4', 'REQ-A-5', 'REQ-A-6'], ['REQ-A-2', 'REQ-A-4', 'REQ-A-5'], ['REQ-A-3']]);
  });

  it('shares one read-only assessment and refuses all ready predictions on a failed final receipt', async () => {
    verifiedChangeFixture();
    verifiedChangeFixture('feat-y');
    write(delta('feat-y'), readFileSync(path.join(tmp, delta('feat-y')), 'utf8').replace('001', '002'));
    const assess = vi.mocked(assessCurrentDrift);
    const normal = assess.getMockImplementation()!;
    const recheck = vi.fn(() => false);
    assess.mockClear().mockImplementationOnce(async cwd => ({ ...await normal(cwd), recheck }));
    const before = snapshotDir(tmp);
    const result = await preview();
    expect(assess).toHaveBeenCalledTimes(1);
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(result.batch?.blocked).toBe(2);
    expect(result.planned).toEqual([]);
    expect(result.archived).toEqual([]);
    expect(snapshotDir(tmp)).toEqual(before);
  });

  it.each(['proposal.md', 'delta-spec.md', 'metadata.yaml', 'directory'])(
    'isolates an escaped %s before indexing batch targets',
    async file => {
      verifiedChangeFixture();
      verifiedChangeFixture('feat-y');
      const source = path.join(tmp, '.prospec/changes/feat-y');
      const outside = mkdtempSync(path.join(os.tmpdir(), 'archive-outside-'));
      try {
        if (file === 'proposal.md') {
          rmSync(path.join(tmp, delta('feat-y')));
          write('.prospec/changes/feat-y/metadata.yaml', 'name: feat-y\ncreated_at: 2026-07-01\nstatus: verified\nscale: quick\nrelated_modules: [lib]\n');
          write('.prospec/changes/feat-y/proposal.md', '## Spec Impact\n- MODIFIED REQ-LIB-001\n');
        }
        const link = file === 'directory' ? source : path.join(source, file);
        const target = path.join(outside, file);
        renameSync(link, target);
        symlinkSync(target, link, file === 'directory' ? 'dir' : 'file');
        const before = snapshotDir(tmp);
        for (const selection of [{ pending: true }, { names: ['feat-x', 'feat-y'] }]) {
          const result = await execute({ cwd: tmp, ...selection, dryRun: true });
          expect(result.archived.map(item => item.name)).toEqual(['feat-x']);
          expect(result.batch?.items.find(item => item.name === 'feat-y')?.requirements ?? []).toEqual([]);
          if (selection.names) expect(result.refused.map(item => item.name)).toContain('feat-y');
        }
        expect(snapshotDir(tmp)).toEqual(before);
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }
    },
  );

  it.each(['proposal.md', 'delta-spec.md', 'tasks.md', 'metadata.yaml', 'chain', 'reentry'])(
    'blocks linked %s before preview or transfer',
    async kind => {
      verifiedChangeFixture();
      const dir = path.join(tmp, '.prospec/changes/feat-x');
      const file = path.join(dir, kind === 'chain' || kind === 'reentry' ? 'proposal.md' : kind);
      renameSync(file, file + '.src');
      if (kind === 'chain') symlinkSync(file + '.src', path.join(dir, 'alias'));
      const target = kind === 'chain' ? 'alias' : kind === 'reentry' ? '../feat-x/proposal.md.src' : file + '.src';
      symlinkSync(target, file);
      const before = snapshotDir(tmp);
      for (const options of [{ pending: true, dryRun: true }, { names: ['feat-x', 'missing'] }, { names: ['feat-x'], dryRun: true }, { names: ['feat-x'] }]) {
        const result = await execute({ cwd: tmp, ...options });
        expect(result.archived).toEqual([]);
        if (options.pending && kind === 'metadata.yaml') {
          expect(result.batch?.total).toBe(0);
        } else {
          if (options.pending) expect(result.batch).toMatchObject({ total: 1, blocked: 1, items: [{ requirements: [] }] });
          expect(result.refused[0]?.reason).toContain(path.basename(file));
          expect(result.refused[0]?.reason).toMatch(/regular file/i);
        }
        expect(snapshotDir(tmp)).toEqual(before);
      }
    },
  );

  it('preserves the original when a relative delta link aliases the summary output', async () => {
    verifiedChangeFixture();
    const dir = path.join(tmp, '.prospec/changes/feat-x');
    renameSync(path.join(dir, 'delta-spec.md'), path.join(dir, 'summary.md'));
    symlinkSync('summary.md', path.join(dir, 'delta-spec.md'));
    const before = snapshotDir(tmp);
    for (const dryRun of [true, false]) {
      const result = await execute({ cwd: tmp, names: ['feat-x', 'missing'], dryRun });
      expect(result.batch?.items.find(i => i.name === 'feat-x')).toMatchObject({ state: 'blocked', requirements: [] });
      expect(result.refused[0]?.reason).toMatch(/delta-spec.md.*regular file/);
      expect(result.planned).toEqual([]);
      expect(result.archived).toEqual([]);
      expect(snapshotDir(tmp)).toEqual(before);
    }
  });

  it('rejects an internal relative chain and still transfers an independent quick change with an attachment link', async () => {
    verifiedChangeFixture();
    verifiedChangeFixture('feat-y');
    const dir = path.join(tmp, '.prospec/changes/feat-x');
    mkdirSync(path.join(dir, 'data'));
    renameSync(path.join(dir, 'proposal.md'), path.join(dir, 'story'));
    symlinkSync('../story', path.join(dir, 'data/alias'));
    symlinkSync('data/alias', path.join(dir, 'proposal.md'));
    write('.prospec/changes/feat-y/metadata.yaml', 'name: feat-y\ncreated_at: 2026-07-01\nstatus: verified\nscale: quick\nrelated_modules: [lib]\n');
    rmSync(path.join(tmp, delta('feat-y')));
    write('.prospec/changes/feat-y/doc', 'attached');
    symlinkSync('doc', path.join(tmp, '.prospec/changes/feat-y/link'));
    const result = await execute({ cwd: tmp, names: ['feat-x', 'feat-y'] });
    expect(result.refused[0]?.reason).toMatch(/proposal.md.*regular file/);
    expect(result.archived.map(c => c.name)).toEqual(['feat-y']);
    expect(readFileSync(path.join(result.archived[0]!.archivePath, 'link'), 'utf8')).toBe('attached');
  });

  it('refuses edits with unchanged REQ IDs after selection', async () => {
    verifiedChangeFixture();
    const file = path.join(tmp, delta('feat-x'));
    const assess = vi.mocked(assessCurrentDrift);
    const normal = assess.getMockImplementation()!;
    assess.mockImplementationOnce(async cwd => {
      writeFileSync(file, readFileSync(file, 'utf8').replace('Details.', 'Changed.'));
      return normal(cwd);
    });
    const result = await execute({ cwd: tmp, names: ['feat-x'] });
    expect(result.archived).toEqual([]);
    expect(result.refused[0]?.reason).toMatch(/changed/);
    expect(readFileSync(file, 'utf8')).toContain('Changed.');
  });

  it('compares staging bytes before writing the summary or synchronizing specs', async () => {
    verifiedChangeFixture();
    const original = transfer.transferBundle;
    const spy = vi.spyOn(transfer, 'transferBundle').mockImplementationOnce(options => original({
      ...options,
      prepare: async (stage, operation) => {
        writeFileSync(path.join(stage, 'tasks.md'), '- [ ] T1 changed');
        await options.prepare!(stage, operation);
      },
    }));
    try {
      const result = await execute({ cwd: tmp, names: ['feat-x'] });
      expect(result.archived).toEqual([]);
      expect(result.skippedDetails?.['feat-x']?.phase).toBe('copying');
      expect(result.skippedReasons['feat-x']).toMatch(/changed/);
      expect(existsSync(path.join(tmp, delta('feat-x')))).toBe(true);
      expect(existsSync(path.join(tmp, 'prospec/specs/features/alpha.md'))).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('excludes a non-string verified status from discovery, conflict indexing and named admission', async () => {
    verifiedChangeFixture();
    verifiedChangeFixture('feat-y');
    write('.prospec/changes/feat-y/metadata.yaml', 'status: [verified]\nscale: standard\nrelated_modules: [lib]\n');
    const before = snapshotDir(tmp);
    const pending = await execute({ cwd: tmp, pending: true, dryRun: true });
    expect(pending.batch).toMatchObject({ total: 1, blocked: 0, items: [{ name: 'feat-x', state: 'ready' }] });
    const named = await execute({ cwd: tmp, names: ['feat-y', 'missing'], allowIncomplete: true });
    expect(named.refused).toMatchObject([{ name: 'feat-y', status: 'unknown' }]);
    expect(named.archived).toEqual([]);
    expect(snapshotDir(tmp)).toEqual(before);
  });

  it('reports unsafe core inputs alongside a named non-verified status', async () => {
    verifiedChangeFixture();
    write('.prospec/changes/feat-x/metadata.yaml', 'status: story\n');
    const tasks = path.join(tmp, '.prospec/changes/feat-x/tasks.md');
    renameSync(tasks, tasks + '.src');
    symlinkSync('tasks.md.src', tasks);
    const before = snapshotDir(tmp);
    for (const dryRun of [true, false]) {
      for (const names of [['feat-x'], ['feat-x', 'missing']]) {
        const result = await execute({ cwd: tmp, dryRun, names });
        expect(result.refused).toMatchObject([{ name: 'feat-x', status: 'story', reason: expect.stringMatching(/tasks\.md.*regular file/) }]);
        expect(result.archived).toEqual([]);
        expect(snapshotDir(tmp)).toEqual(before);
      }
    }
  });

  it('holds malformed declared impact for clarification', async () => {
    verifiedChangeFixture();
    write('.prospec/changes/feat-x/metadata.yaml', 'name: feat-x\ncreated_at: 2026-07-01\nstatus: verified\nscale: quick\nrelated_modules: [lib]\n');
    write('.prospec/changes/feat-x/proposal.md', '# Proposal\n## Spec Impact\n- ADDED REQ-A-4\n- MODIFIED REQ-unknown\n');
    expect((await preview()).refused[0]?.reason).toMatch(/Spec Impact/);
  });
});

describe('execute dry-run (REQ-SERVICES-071)', () => {
  it('performs zero filesystem writes and marks the result as dry-run', async () => {
    verifiedChangeFixture();
    const before = snapshotDir(tmp);

    const result = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });

    expect(result.dryRun).toBe(true);
    expect(result.planned.length).toBeGreaterThan(0);
    expect(snapshotDir(tmp)).toEqual(before);
  });

  it('reports every planned mutation: move, summary, spec-sync, metadata, product, feature-map', async () => {
    verifiedChangeFixture();

    const result = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });

    const targets = result.planned.map((p) => p.target);
    const today = new Date().toISOString().slice(0, 10);
    const archiveDir = path.join(tmp, '.prospec', 'archive', `${today}-feat-x`);
    expect(targets).toContain(archiveDir);
    expect(targets).toContain(path.join(archiveDir, 'summary.md'));
    expect(targets).toContain(path.join(tmp, 'prospec', 'specs', 'features', 'alpha.md'));
    expect(targets).toContain(path.join(archiveDir, 'metadata.yaml'));
    expect(targets).toContain(path.join(tmp, 'prospec', 'specs', 'product.md'));
    expect(targets).toContain(path.join(tmp, 'prospec', 'ai-knowledge', 'feature-map.yaml'));
    expect(result.archived).toHaveLength(1);
    expect(result.archived[0]!.archivePath).toBe(archiveDir);
    expect(result.affectedModules).toContain('lib');
  });

  it('dry-run predictions match the subsequent real run (replay equivalence, both directions)', async () => {
    verifiedChangeFixture();

    const dry = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });
    const before = snapshotDir(tmp);
    const real = await execute({ cwd: tmp, names: ['feat-x'] });
    const after = snapshotDir(tmp);

    expect(real.dryRun).toBe(false);
    expect(real.archived[0]!.archivePath).toBe(dry.archived[0]!.archivePath);
    expect([...real.specFiles].sort()).toEqual([...dry.specFiles].sort());
    expect(real.affectedModules.sort()).toEqual(dry.affectedModules.sort());

    // dry ⊆ real: every dry-run planned target materialized in the real run
    for (const p of dry.planned) {
      expect(existsSync(p.target), `planned target missing after real run: ${p.target}`).toBe(true);
    }
    const meta = readFileSync(path.join(real.archived[0]!.archivePath, 'metadata.yaml'), 'utf-8');
    expect(meta).toContain('status: archived');

    // real ⊆ dry: every path the real run created or changed was predicted —
    // either a planned target itself, a parent dir ensureDir made for one, or
    // content landing inside the planned archive move destination
    const archiveDir = dry.archived[0]!.archivePath;
    const plannedTargets = dry.planned.map((p) => p.target);
    const unpredicted = [...after.keys()]
      .filter((rel) => !before.has(rel) || before.get(rel) !== after.get(rel))
      .map((rel) => path.join(tmp, rel))
      .filter(
        (abs) =>
          !plannedTargets.some((t) => abs === t || t.startsWith(abs)) &&
          !abs.startsWith(archiveDir) &&
          !abs.startsWith(path.join(tmp, '.prospec', 'history-operations')),
      );
    expect(unpredicted).toEqual([]);
  });

  it('carries droppedBehavior through execute() identically in both modes (REQ-SERVICES-073)', async () => {
    // The detector is unit-tested at the syncToFeatureSpecs layer, but nothing
    // covered execute()'s propagation — a regression there would surface as a
    // silently empty worklist with the whole suite green.
    verifiedChangeFixture();
    write(
      'prospec/specs/features/alpha.md',
      '---\nfeature: alpha\nstatus: active\nlast_updated: 2026-01-01\n---\n\n# alpha\n\n## User Stories\n\n### US-1: existing\n\n#### REQ-LIB-002: Existing behavior\nStatement.\n- WHEN the original condition holds, THEN the original consequence follows\n\n## Edge Cases\n\n- edge\n',
    );
    write(
      '.prospec/changes/feat-x/delta-spec.md',
      '# Delta Spec\n\n## MODIFIED\n\n### REQ-LIB-002: Existing behavior\n\n**Feature:** alpha\n**Story:** US-1\n\n**Spec:**\nRestated.\n- WHEN a brand new condition holds, THEN a brand new consequence follows\n\n---\n',
    );

    const dry = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });
    const real = await execute({ cwd: tmp, names: ['feat-x'] });

    expect(dry.droppedBehavior).toEqual([
      {
        feature: 'alpha',
        reqId: 'REQ-LIB-002',
        bullets: ['- WHEN the original condition holds, THEN the original consequence follows'],
      },
    ]);
    expect(real.droppedBehavior).toEqual(dry.droppedBehavior);
  });

  it.each([false, true])('keeps a mixed new-feature refusal in its source directory without any writes, dryRun=%s', async (dryRun) => {
    verifiedChangeFixture();
    write(
      '.prospec/changes/feat-x/delta-spec.md',
      `# Delta Spec

## ADDED

### REQ-LIB-001: Healthy new behavior

**Feature:** alpha
**Story:** US-1

**Spec:**
Complete behavior for alpha.

---

### REQ-LIB-002: Refused new behavior

**Feature:** alpha
**Story:** US-1

**Spec:**
Opening statement.
**Scenarios:**
- WHEN invoked, THEN the complete behavior survives

---

### REQ-LIB-003: Independent healthy feature

**Feature:** beta
**Story:** US-1

**Spec:**
Complete behavior for beta.

---
`,
    );
    const before = snapshotDir(tmp);

    const result = await execute({ cwd: tmp, names: ['feat-x'], dryRun });

    expect(result.dryRun).toBe(dryRun);
    expect(result.refused).toEqual([]);
    expect(result.skipped).toEqual(['feat-x']);
    expect(result.refusedRequirements).toEqual([
      expect.objectContaining({ kind: 'truncation', feature: 'alpha', reqId: 'REQ-LIB-002' }),
    ]);
    expect(result.archived).toEqual([]);
    expect(result.specFiles).toEqual([]);
    expect(result.planned).toEqual([]);
    expect(result.pendingConvergence).toEqual([]);
    expect(existsSync(path.join(tmp, '.prospec', 'changes', 'feat-x', 'delta-spec.md'))).toBe(true);
    expect(existsSync(path.join(tmp, '.prospec', 'archive'))).toBe(false);
    expect(existsSync(path.join(tmp, 'prospec', 'specs', 'features', 'alpha.md'))).toBe(false);
    expect(existsSync(path.join(tmp, 'prospec', 'specs', 'features', 'beta.md'))).toBe(false);
    expect(snapshotDir(tmp)).toEqual(before);
  });

  it('predicts the feature-map bootstrap even when every feature slug is unsafe (spec-sync writes no file but still creates the dir)', async () => {
    verifiedChangeFixture();
    write(
      '.prospec/changes/feat-x/delta-spec.md',
      '# Delta Spec\n\n## ADDED\n\n### REQ-LIB-001: New helper\n\n**Feature:** user profile\n**Story:** US-1\n\n**Description:**\nDetails.\n\n---\n',
    );

    const dry = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });

    expect(dry.specFiles).toHaveLength(0);
    const featureMapPath = path.join(tmp, 'prospec', 'ai-knowledge', 'feature-map.yaml');
    expect(dry.planned.map((p) => p.target)).toContain(featureMapPath);

    const real = await execute({ cwd: tmp, names: ['feat-x'] });
    expect(real.specFiles).toHaveLength(0);
    expect(existsSync(featureMapPath)).toBe(true);
  });

  it('distinguishes the product.md bootstrap from the splice, and names what the splice touches', async () => {
    // The old detail said "regenerate product.md from Feature Specs" in both
    // states — the preview never warned that authored content was at stake.
    verifiedChangeFixture();
    const productPath = path.join(tmp, 'prospec', 'specs', 'product.md');

    const bootstrap = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });
    const bootstrapDetail = bootstrap.planned.find((p) => p.target === productPath)?.detail ?? '';

    write('prospec/specs/product.md', '---\nproduct: test-project\nlast_updated: 2020-01-01\n---\n\n# test-project\n\n## Feature Map\n\n_(No active features yet)_\n');
    const splice = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });
    const spliceDetail = splice.planned.find((p) => p.target === productPath)?.detail ?? '';

    expect(bootstrapDetail).toMatch(/bootstrap/i);
    expect(spliceDetail).toMatch(/splice/i);
    expect(spliceDetail).toContain('## Feature Map');
    expect(spliceDetail).not.toBe(bootstrapDetail);
  });

  it('retains named merge decisions on a post-publication sync failure', async () => {
    verifiedChangeFixture();
    mkdirSync(path.join(tmp, 'prospec', 'specs', 'product.md'), { recursive: true });
    const target = 'a'.repeat(40);
    const result = await execute({ cwd: tmp, names: ['feat-x'], merged: ['feat-x=' + target] });
    expect(result.syncError).toMatch(/Product spec sync failed.*retained bundles/);
    expect(result.archived[0]?.archiveIdentity).toBeTruthy();
    expect(result.mergeDecisions?.['feat-x']?.target).toBe(target);
  });

  it('reports product.md write failure and the retained canonical history', async () => {
    verifiedChangeFixture();
    mkdirSync(path.join(tmp, 'prospec', 'specs', 'product.md'), { recursive: true });
    await expect(execute({ cwd: tmp, names: ['feat-x'] })).rejects.toThrow(/Product spec sync failed.*retained bundles/);
    expect(readdirSync(path.join(tmp, '.prospec', 'archive'))).toHaveLength(1);
  });

  it('previews the unclosed-fence refusal as a planned non-mutation, and honours it', async () => {
    verifiedChangeFixture();
    const malformed = '---\nproduct: test-project\nlast_updated: 2020-01-01\n---\n\n## Vision\n\n```md\nnever closed\n\n## Feature Map\n\n### alpha\n\nAuthored.\n→ [features/alpha.md](features/alpha.md)\n';
    write('prospec/specs/product.md', malformed);
    const productPath = path.join(tmp, 'prospec', 'specs', 'product.md');

    const dry = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });
    const entry = dry.planned.find((p) => p.target === productPath);
    expect(entry?.action).toBe('skip');
    expect(entry?.detail).toMatch(/unclosed code fence/i);

    await execute({ cwd: tmp, names: ['feat-x'] });
    expect(readFileSync(productPath, 'utf-8')).toBe(malformed);
  });

  it('previews the near-miss-heading refusal as a planned non-mutation, and honours it', async () => {
    verifiedChangeFixture();
    // The heading a downstream author writes: same words, decorated with a count.
    // Appending past it grows a SECOND feature map that then drifts from the first.
    const authored = '---\nproduct: test-project\nlast_updated: 2020-01-01\n---\n\n## Feature Map (34 active)\n\n### alpha\n\nCurated by hand.\n→ [features/alpha.md](features/alpha.md)\n';
    write('prospec/specs/product.md', authored);
    const productPath = path.join(tmp, 'prospec', 'specs', 'product.md');

    const dry = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });
    const entries = dry.planned.filter((p) => p.target === productPath);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.action).toBe('skip');
    expect(entries[0]?.detail).toContain('Feature Map (34 active)');

    const real = await execute({ cwd: tmp, names: ['feat-x'] });
    expect(readFileSync(productPath, 'utf-8')).toBe(authored);
    expect(real.productSpecDeclined?.reason).toBe('near-miss-heading');
  });

  it('predicts the missing-features-dir refusal instead of staying silent about it', async () => {
    verifiedChangeFixture();
    write('prospec/specs/product.md', '---\nproduct: test-project\nlast_updated: 2020-01-01\n---\n\n## Feature Map\n\n### alpha\n\nAuthored.\n→ [features/alpha.md](features/alpha.md)\n');
    // a delta-spec with no routes leaves specs/features/ untouched
    write('.prospec/changes/feat-x/delta-spec.md', '# Delta Spec\n\n## ADDED\n\n_No requirements._\n');

    const dry = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });
    const entries = dry.planned.filter((p) => p.target.endsWith('product.md'));
    expect(entries).toHaveLength(1);
    expect(entries[0]?.action).toBe('skip');

    const before = readFileSync(path.join(tmp, 'prospec', 'specs', 'product.md'), 'utf-8');
    const real = await execute({ cwd: tmp, names: ['feat-x'] });
    expect(readFileSync(path.join(tmp, 'prospec', 'specs', 'product.md'), 'utf-8')).toBe(before);
    expect(real.productSpecDeclined?.reason).toBe('missing-features-dir');
  });

  it('reports no decline when the splice actually runs', async () => {
    verifiedChangeFixture();
    write('prospec/specs/product.md', '---\nproduct: test-project\nlast_updated: 2020-01-01\n---\n\n## Feature Map\n\n_(No active features yet)_\n');

    const real = await execute({ cwd: tmp, names: ['feat-x'] });
    expect(real.productSpecDeclined).toBeNull();
  });

  it('respects feature-map no-clobber in the planned output', async () => {
    verifiedChangeFixture();
    write('prospec/ai-knowledge/feature-map.yaml', 'features:\n  - feature: alpha\n    modules: [lib]\n    status: active\n');

    const result = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });

    const featureMapPlan = result.planned.filter((p) =>
      p.target.endsWith('feature-map.yaml'),
    );
    expect(featureMapPlan).toHaveLength(0);
  });

  it('mirrors the real-run skip when the archive directory already exists', async () => {
    verifiedChangeFixture();
    const today = new Date().toISOString().slice(0, 10);
    write(path.join('.prospec', 'archive', `${today}-feat-x`, 'placeholder.md'), 'x\n');

    const dry = await execute({ cwd: tmp, names: ['feat-x'], dryRun: true });
    const real = await execute({ cwd: tmp, names: ['feat-x'] });

    expect(dry.skipped).toContain('feat-x');
    expect(dry.archived).toHaveLength(0);
    expect(real.skipped).toContain('feat-x');
    expect(real.archived).toHaveLength(0);
  });
});

describe('named-target refusal reporting (REQ-SERVICES-071)', () => {
  it('reports a named change with non-target status as refused with its status and reason', async () => {
    verifiedChangeFixture('feat-x');
    write('.prospec/changes/feat-y/metadata.yaml', 'name: feat-y\ncreated_at: 2026-07-01T00:00:00.000Z\nstatus: tasks\nscale: quick\n');

    const result = await execute({ cwd: tmp, names: ['feat-y'] });

    expect(result.archived).toHaveLength(0);
    expect(result.refused).toEqual([
      {
        name: 'feat-y',
        status: 'tasks',
        reason: expect.stringContaining('verified'),
      },
    ]);
  });

  it('refuses an existing change whose metadata.yaml is unparseable, never misreporting it as notFound', async () => {
    verifiedChangeFixture('feat-x');
    write('.prospec/changes/feat-broken/metadata.yaml', 'status: [unclosed\n');

    const result = await execute({ cwd: tmp, names: ['feat-broken'] });

    expect(result.notFound).toHaveLength(0);
    expect(result.refused).toEqual([
      {
        name: 'feat-broken',
        status: 'unknown',
        reason: expect.stringContaining('metadata.yaml'),
      },
    ]);
  });

  it('reports a named change that does not exist as notFound', async () => {
    verifiedChangeFixture('feat-x');

    const result = await execute({ cwd: tmp, names: ['nope'] });

    expect(result.notFound).toEqual(['nope']);
    expect(result.refused).toHaveLength(0);
    expect(result.archived).toHaveLength(0);
  });

  it('keeps the unnamed default flow backward-compatible (no refusals, not dry-run)', async () => {
    verifiedChangeFixture('feat-x');

    const result = await execute({ cwd: tmp });

    expect(result.archived).toHaveLength(1);
    expect(result.refused).toEqual([]);
    expect(result.notFound).toEqual([]);
    expect(result.dryRun).toBe(false);
    expect(result.planned).toEqual([]);
  });
});
