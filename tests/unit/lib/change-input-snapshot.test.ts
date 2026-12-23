import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as childProcess from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProspecConfigSchema } from '../../../src/types/config.js';
import { computeChangeState, computeEvidenceStates, projectHistoricalInputs, type TestInputContext } from '../../../src/lib/drift-sources.js';
import { gitIn } from '../../helpers/git-fixture.js';

vi.mock('node:child_process', async (original) => ({ ...await original<typeof import('node:child_process')>() }));
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let root: string;
let project: string;
const git = (...args: string[]) => gitIn(root, ...args);
const put = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
  writeFileSync(path.join(project, file), text);
};
const map = (...paths: string[][]) => put('prospec/ai-knowledge/module-map.yaml',
  JSON.stringify({ modules: paths.map((paths) => ({ name: 'lib', paths, keywords: [] })) }));
const context = (dependencies: string[] = [], base = 'refs/heads/main'): TestInputContext => ({
  config: ProspecConfigSchema.parse({
    project: { name: 'fixture' }, test_evidence: { scope: 'change', base, dependencies },
  }),
  configBytes: readFileSync(path.join(project, '.prospec.yaml')),
  command: 'node suite.js',
});
const capture = (ctx = context()) => computeEvidenceStates(project, ctx);
const projectInputs = (modules: unknown = [], ctx = context(), name = 'one') => {
  const { review, test } = capture(ctx).forChange!(name, modules);
  const scope = review.identity.scopeDigest;
  expect(scope, review.reason).toMatch(/^[a-f0-9]{64}$/);
  expect(review.identity).toEqual({ fingerprintVersion: 'change-review-v1', scope: 'change-inputs-v1', scopeDigest: scope });
  expect(test.identity).toEqual({ fingerprintVersion: 'change-test-v1', scope: 'change-inputs-v1', scopeDigest: scope, testPolicy: { version: 2, scope_digest: scope } });
  expect(test.digest, test.reason).toBeTruthy();
  expect(review.digest, review.reason).toBeTruthy();
  expect(review.digest).not.toBe(test.digest);
  return { review: review.digest, test: test.digest, scope };
};
const refused = (states = capture(), modules: unknown = []) => {
  const pair = states.forChange!('bad', modules);
  for (const state of [pair.review, pair.test]) {
    expect(state).toMatchObject({ digest: null, reason: expect.any(String), identity: { scope: 'change-inputs-v1' } });
    expect(state.identity.scopeDigest).toBeUndefined();
  }
};
const commit = () => { git('add', '-u'); git('commit', '-qm', 'mainline'); };
function checkout(directory: string) {
  const child = path.join(root, directory);
  const parent = path.dirname(child);
  const name = path.basename(child);
  git('init', '-q', child);
  put(`${directory}/code.ts`, 'old');
  gitIn(child, 'add', 'code.ts'); gitIn(child, 'commit', '-qm', 'pin');
  writeFileSync(path.join(parent, '.gitmodules'), `[submodule "${name}"]\n path = ${name}\n url = ./${name}\n`);
  gitIn(parent, 'config', `submodule.${name}.active`, 'true');
  gitIn(parent, 'add', '.gitmodules', name); gitIn(parent, 'commit', '-qm', 'add module');
  return child;
}
beforeEach(() => {
  project = root = mkdtempSync(path.join(os.tmpdir(), 'change-inputs-'));
  git('init', '-q', '-b', 'main');
  put('.prospec.yaml', 'project: {name: fixture}\n');
  put('src/a.ts', 'one'); put('src/b.js', 'two'); put('shared', 'base');
  git('add', 'src', 'shared'); git('commit', '-qm', 'base');
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });

describe('change inputs', () => {
  it('keeps the full snapshot and binds target, ref, config bytes and test-only command', () => {
    expect(capture().repository).toEqual(computeChangeState(root));
    const before = projectInputs();
    git('branch', 'same');
    expect(projectInputs([], context([], 'refs/heads/same')).scope).not.toBe(before.scope);
    expect(projectInputs([], context(), 'two').scope).not.toBe(before.scope);
    const alternate = projectInputs([], { ...context(), command: 'other' });
    expect(alternate.review).toBe(before.review); expect(alternate.test).not.toBe(before.test);
    const stale = context();
    put('.prospec.yaml', '# changed\nproject: {name: fixture}\n');
    refused(capture(stale));
    const after = projectInputs();
    expect(after.scope).toBe(before.scope);
    expect(after.review).not.toBe(before.review); expect(after.test).not.toBe(before.test);
  });

  it('keeps a shared diff over staging and equivalent history, with deleted and renamed source paths', () => {
    git('switch', '-qc', 'feature');
    const original = projectInputs();
    put('.prospec/report', 'bookkeeping'); put('ignored', 'untracked'); git('add', '-f', '.prospec/report');
    expect(projectInputs()).toEqual(original);
    put('shared', 'edited');
    const changed = projectInputs();
    expect(changed.scope).not.toBe(original.scope);
    git('add', 'shared'); expect(projectInputs()).toEqual(changed);
    commit(); expect(projectInputs()).toEqual(changed);
    put('shared', 'more edits');
    const more = projectInputs();
    expect(more.scope).toBe(changed.scope);
    expect(more.test).not.toBe(changed.test); expect(more.review).not.toBe(changed.review);
    unlinkSync(path.join(root, 'shared'));
    const deleted = projectInputs();
    expect(deleted.scope).not.toBe(original.scope);
    expect(deleted.scope).not.toBe(changed.scope);
    commit(); expect(projectInputs()).toEqual(deleted);
    git('mv', 'src/a.ts', 'new');
    const renamed = projectInputs();
    git('restore', '--source=main', '--staged', '--worktree', 'src/a.ts');
    expect(projectInputs().scope).not.toBe(renamed.scope);
  });

  it('projects raw module paths and exact dependencies independently of diff and unrelated stamps', () => {
    map(['src/*.ts']);
    const inputs = () => projectInputs(['lib']);
    const before = inputs();
    const deps = () => projectInputs([], context(['shared']));
    const fixture = deps();
    put('shared', 'changed'); put('src/b.js', 'changed'); commit();
    expect(inputs()).toEqual(before);
    expect(deps().test).not.toBe(fixture.test); expect(deps().review).not.toBe(fixture.review);
    put('src/a.ts', 'changed'); commit();
    const changed = inputs();
    expect(changed.scope).toBe(before.scope);
    expect(changed.review).not.toBe(before.review); expect(changed.test).not.toBe(before.test);
    map(['src/a.ts']);
    expect(inputs().scope).not.toBe(changed.scope);
    map(['src/*.ts', 'src/*.ts']);
    expect(projectInputs(['lib', 'lib'])).toEqual(changed);
    put('prospec/ai-knowledge/module-map.yaml', 'modules: [{name: lib, paths: ["src/*.ts"], keywords: [], source_digest: other}]');
    expect(inputs()).toEqual(changed);
    put('src/new.ts', 'new'); git('add', 'src/new.ts'); commit();
    expect(inputs().scope).not.toBe(changed.scope);
  });

  it('withholds unavailable module and dependency selections per target', () => {
    const states = capture();
    expect(states.forChange!('bad', undefined).review.digest).toBeNull();
    refused(states, ['lib']);
    expect(states.forChange!('good', []).test.digest).toBeTruthy();
    for (const paths of [[[]], [['src', '../escape']], [['src'], ['src']]]) {
      map(...paths); refused(capture(), ['lib']);
    }
    refused(capture(context(['src'])));
    unlinkSync(path.join(project, 'shared')); refused(capture(context(['shared'])));
  });

  it('limits the diff to the nested project and the correct file with the same name', () => {
    project = path.join(root, 'nested');
    put('shared', 'inner'); put('.prospec.yaml', 'fixture');
    git('add', 'nested'); commit();
    const before = projectInputs();
    git('switch', '-qc', 'feature');
    writeFileSync(path.join(root, 'shared'), 'outer');
    expect(projectInputs()).toEqual(before);
    put('shared', 'changed');
    expect(projectInputs().scope).not.toBe(before.scope);
  });

  it.skipIf(process.platform === 'win32')('follows directory links and intermediate targets transitively and binds the executable bit', () => {
    symlinkSync('src', path.join(root, 'middle')); symlinkSync('middle', path.join(root, 'entry'));
    git('add', 'middle', 'entry'); commit();
    const inputs = () => projectInputs([], context(['entry']));
    const before = inputs();
    put('src/a.ts', 'new'); commit();
    const content = inputs();
    expect(content.test).not.toBe(before.test);
    chmodSync(path.join(root, 'src/a.ts'), 0o755); git('config', 'core.filemode', 'false');
    expect(inputs().review).not.toBe(content.review);
    const executable = inputs();
    unlinkSync(path.join(root, 'middle')); symlinkSync('./src', path.join(root, 'middle')); commit();
    expect(inputs().test).not.toBe(executable.test);
    put('src/unrepresented', 'untracked'); refused();
  });

  it('includes checkout bytes, ignores submodule scratch files and notices tracked and pin differences', () => {
    const child = path.join(root, 'vendor');
    git('init', '-q', child); put('vendor/child', 'old');
    gitIn(child, 'add', 'child'); gitIn(child, 'commit', '-qm', 'pin');
    git('add', 'vendor'); commit();
    const before = projectInputs();
    const selected = () => projectInputs([], context(['vendor/child']));
    const original = selected();
    put('vendor/scratch', 'new');
    expect(projectInputs()).toEqual(before);
    put('vendor/child', 'tracked');
    const edited = projectInputs();
    expect(edited.scope).not.toBe(before.scope);
    gitIn(child, 'commit', '-qam', 'moved');
    expect(projectInputs()).toEqual(edited);
    git('add', 'vendor'); commit();
    expect(projectInputs()).toEqual(before);
    expect(selected().review).not.toBe(original.review);
    gitIn(child, 'update-index', '--assume-unchanged', 'child');
    refused();
  });

  it('matches both a gitlink and its recursively expanded files with Git globs', () => {
    const child = checkout('vendor');
    const inner = checkout('vendor/inner');
    commit();
    const selected = () => projectInputs(['lib']);
    map(['**/*.ts']);
    const before = selected();
    map(['vend*']);
    const direct = selected();
    map(['vendor/inn*']);
    const nested = selected();
    map(['vendor/no*']);
    const excluded = selected();
    put('vendor/inner/code.ts', 'new');
    gitIn(inner, 'commit', '-qam', 'new child');
    gitIn(child, 'commit', '-qam', 'new pin'); commit();
    expect(selected()).toEqual(excluded);
    map(['vendor/inn*']);
    expect(selected().test).not.toBe(nested.test);
    expect(selected().review).not.toBe(nested.review);
    map(['vend*']);
    expect(selected().test).not.toBe(direct.test);
    map(['**/*.ts']);
    const after = selected();
    expect(after.scope).toBe(before.scope);
    expect(after.test).not.toBe(before.test);
    expect(after.review).not.toBe(before.review);
    git('config', 'submodule.vendor.active', 'false');
    const incomplete = capture();
    refused(incomplete, ['lib']);
    expect(incomplete.forChange!('unrelated', []).review.digest).toBeTruthy();
  });

  it.each(['membership', 'assume-unchanged'])('refuses changed nested index %s even with an already dirty gitlink', (source) => {
    checkout('vendor');
    const inner = checkout('vendor/inner');
    put('vendor/code.ts', 'dirty');
    const original = childProcess.execFileSync;
    let moved = false;
    vi.spyOn(childProcess, 'execFileSync').mockImplementation(((cmd: string, args: string[], opts: childProcess.ExecFileSyncOptions) => {
      const result = original(cmd, args, opts);
      if (!moved && args.includes('ls-files') && String(opts.cwd).endsWith(path.join('vendor', 'inner'))) {
        moved = true;
        if (source === 'membership') {
          put('vendor/inner/new.ts', 'staged'); gitIn(inner, 'add', 'new.ts');
        } else gitIn(inner, 'update-index', '--assume-unchanged', 'code.ts');
      }
      return result;
    }) as typeof original);
    refused();
    expect(moved).toBe(true);
  });

  it('honors an alternate index for both the diff and module globs', () => {
    map(['src/*.ts']);
    const before = projectInputs(['lib']);
    const shared = projectInputs();
    vi.stubEnv('GIT_INDEX_FILE', path.join(root, '.git', 'alternate'));
    vi.stubEnv('GIT_LITERAL_PATHSPECS', '1');
    git('read-tree', 'HEAD');
    expect(projectInputs(['lib'])).toEqual(before);
    git('rm', '--cached', 'src/a.ts');
    expect(projectInputs().scope).not.toBe(shared.scope);
    expect(projectInputs(['lib']).scope).not.toBe(before.scope);
  });

  it('never projects a smaller glob from an index that changed after content capture', () => {
    map(['src/*.ts']);
    const expected = projectInputs(['lib']);
    const states = capture();
    git('rm', '--cached', 'src/a.ts');
    const changed = states.forChange!('one', ['lib']).review;
    expect([expected.review, null]).toContain(changed.digest);
    git('add', 'src/a.ts');
    const calls = vi.spyOn(childProcess, 'execFileSync');
    expect(states.forChange!('one', ['lib']).test.digest).toBe(changed.digest === null ? null : expected.test);
    expect(states.forChange!('two', ['lib']).review.digest === null).toBe(changed.digest === null);
    expect(calls).not.toHaveBeenCalled();
  });

  it('rejects a hidden index entry only in change mode, preserving default reads', () => {
    git('update-index', '--assume-unchanged', 'shared');
    expect(computeChangeState(root).digest).toBeTruthy(); refused();
    git('update-index', '--no-assume-unchanged', 'shared');
    git('update-index', '--skip-worktree', 'shared'); refused();
  });

  it('refuses missing, symbolic, unrelated, ambiguous and shallow bases', () => {
    const branch = 'refs/heads/base';
    const check = () => refused(capture(context([], branch)));
    check(); git('symbolic-ref', branch, 'refs/heads/main'); check();
    git('symbolic-ref', '--delete', branch);
    const tree = git('rev-parse', 'HEAD^{tree}');
    const side = git('commit-tree', tree, '-m', 'side');
    git('update-ref', branch, side); check();
    const main = git('rev-parse', 'HEAD');
    git('update-ref', branch, git('commit-tree', tree, '-p', main, '-p', side, '-m', 'left'));
    git('update-ref', 'HEAD', git('commit-tree', tree, '-p', side, '-p', main, '-m', 'right'));
    check();
    put('.git/shallow', git('rev-parse', 'HEAD') + '\n'); refused();
  });

  it('requires committed HEAD and a direct ref, including remote-tracking refs', () => {
    const remote = 'refs/remotes/origin/main';
    git('update-ref', remote, 'HEAD');
    const ctx = context([], remote);
    expect(projectInputs([], ctx).review).toBeTruthy();
    git('symbolic-ref', 'HEAD', 'refs/heads/unborn');
    refused(capture(ctx));
  });

  it.each(['HEAD', 'base', 'diff', 'module paths'])('refuses an observed change in %s during capture', (source) => {
    git('switch', '-qc', 'feature');
    map(['src']);
    const original = childProcess.execFileSync;
    let moved = false;
    vi.spyOn(childProcess, 'execFileSync').mockImplementation(((cmd: string, args: string[], opts: childProcess.ExecFileSyncOptions) => {
      const result = original(cmd, args, opts);
      if (!moved && args.includes('diff')) {
        moved = true;
        if (source === 'diff') put('shared', 'changed');
        else if (source === 'module paths') map(['src/a.ts']);
        else git('update-ref', source === 'base' ? 'refs/heads/main' : 'HEAD', git('commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'new'));
      }
      return result;
    }) as typeof original);
    const states = capture();
    refused(states, ['lib']);
    if (source === 'module paths') expect(states.forChange!('other', []).test.digest).toBeTruthy();
    expect(moved).toBe(true);
  });

  it('shares bounded diff and glob observations for all targets', () => {
    map(['src/*.ts']);
    const call = vi.spyOn(childProcess, 'execFileSync');
    const states = capture();
    expect(states.forChange!('one', ['lib']).review.digest).toBeTruthy();
    const count = call.mock.calls.length;
    expect(states.forChange!('two', ['lib']).test.digest).toBeTruthy();
    expect(call.mock.calls.length).toBe(count);
    const calls = call.mock.calls.map(([, args]) => args as readonly string[]);
    expect(calls.filter((args) => args.includes(':(glob)src/*.ts'))).toHaveLength(1);
    expect(calls.filter((args) => args.includes('diff'))).toHaveLength(2);
    expect(count).toBeLessThan(25);
  });
});

it('exposes Git anchors separately from ordinary identities unless merge reuse is off', () => {
  const head = git('rev-parse', 'HEAD');
  git('rm', 'shared');
  const ctx = context();
  ctx.config.test_evidence!.reuse_after_merge = false;
  const ordinary = capture(ctx);
  expect(ordinary.mergeBasis).toBeUndefined();
  expect(ordinary.replay).toBeUndefined();
  delete ctx.config.test_evidence!.reuse_after_merge;
  const withMergeBasis = capture(ctx);
  ctx.config.test_evidence!.reuse_after_merge = true;
  expect(capture(ctx).mergeBasis).toEqual(withMergeBasis.mergeBasis);
  expect(withMergeBasis.mergeBasis).toEqual({ head, tip: head, ancestor: head, paths: ['shared'] });
  expect(withMergeBasis.forChange!('x', [])).toEqual(ordinary.forChange!('x', []));
  expect(withMergeBasis.replay!('x', [], ['src/a.ts'])).not.toEqual(withMergeBasis.forChange!('x', []));
});

it('shares projection and byte framing with historical members', () => {
  const ctx = context(['shared']);
  ctx.config.test_evidence!.reuse_after_merge = true;
  map(['src/**']);
  put('src/a.ts', 'edited');
  const states = capture(ctx);
  const ordinary = states.forChange!('x', ['lib']);
  const entries = new Map(['src/a.ts', 'src/b.js', 'shared'].map(file => [file, { mode: '100644', oid: '' }]));
  const projectHistory = () => projectHistoricalInputs(project, ctx, states.mergeBasis!.paths, {
    entries, glob: () => [...entries.keys()].filter(file => file.startsWith('src/')),
    read: file => readFileSync(path.join(project, file)),
  }, 'x', ['lib']);
  expect(projectHistory().review.digest).toEqual(ordinary.review.digest);
  expect(projectHistory().test.digest).toEqual(ordinary.test.digest);
  entries.get('src/a.ts')!.mode = '100755';
  expect(projectHistory().review.digest).not.toBe(ordinary.review.digest);
  entries.get('src/a.ts')!.mode = '100644';
  put('shared', 'changed');
  expect(projectHistory().test.digest).not.toBe(ordinary.test.digest);
  map(['src']);
  expect(projectHistory().review.identity).not.toEqual(ordinary.review.identity);
  put('.prospec.yaml', 'other');
  expect(projectHistory).toThrow(/configuration/i);
});
