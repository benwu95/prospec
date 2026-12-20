import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyMergeHistory, withHistoricalTree } from '../../../src/lib/git-tree-inputs.js';
import { usePrivateTmpdir } from '../../helpers/private-tmpdir.js';
import { gitIn, imageOf } from '../../helpers/git-fixture.js';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const temp = usePrivateTmpdir('git-tree-inputs');
let root: string;
let cwd: string;
const git = (...args: string[]) => gitIn(root, ...args);
const put = (file: string, data: string | Buffer) => {
  mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  writeFileSync(path.join(cwd, file), data);
};
function commit() {
  git('add', '.');
  git('commit', '-qm', 'fixture');
  return git('rev-parse', 'HEAD');
}
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'tree-fixture-'));
  cwd = path.join(root, 'project');
  git('init', '-q', '-b', 'trunk');
  put('old', 'initial');
  commit();
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

function history(extraResolution = false) {
  const ancestor = git('rev-parse', 'HEAD');
  git('switch', '-qc', 'topic');
  git('mv', 'project/old', 'project/new');
  put('.prospec/state', 'ignored');
  writeFileSync(path.join(root, 'outside'), 'ignored');
  const topic = commit();
  git('switch', '-q', 'trunk');
  put('other', 'unrelated');
  const first = commit();
  git('merge', '--no-ff', '--no-commit', 'topic');
  if (extraResolution) put('extra', 'resolution');
  const target = commit();
  put('other', 'later');
  const later = commit();
  const basis = { head: ancestor, tip: ancestor, ancestor, paths: ['new', 'old'] };
  const current = { head: later, tip: later, ancestor: later, paths: [] };
  return { topic, first, target, basis, current };
}

it('links a delayed two-parent merge using both rename paths in the project only', () => {
  const { topic, first, target, basis, current } = history();
  git('replace', target, first);
  vi.stubEnv('GIT_DIR', '/missing');
  expect(verifyMergeHistory(cwd, target, basis, current)).toBe(topic);
  expect(verifyMergeHistory(cwd, target, { ...basis, head: topic, tip: first }, current)).toBe(topic);
});

it('requires a full oid, both first-parent chains and two parents', () => {
  const { first, target, basis, current } = history();
  for (const bad of ['--all', target.slice(0, 12), target + '000000000000000000000000']) {
    expect(() => verifyMergeHistory(cwd, bad, basis, current)).toThrow(/full/);
  }
  expect(() => verifyMergeHistory(cwd, first, basis, current)).toThrow(/two parents/);
  const indirect = git('commit-tree', target + '^{tree}', '-p', first, '-p', target, '-m', 'indirect');
  for (const key of ['head', 'tip']) {
    expect(() => verifyMergeHistory(cwd, target, basis, { ...current, [key]: indirect })).toThrow(/first-parent/);
  }
});

it('requires the original anchors, fork and feature paths', () => {
  const { topic, first, target, basis, current } = history();
  for (const invalid of [{ head: first }, { tip: topic }, { ancestor: first }, { paths: ['new'] }, { paths: ['new', 'old', 'old'] }]) {
    expect(() => verifyMergeHistory(cwd, target, { ...basis, ...invalid }, current)).toThrow(/lineage|fork|paths/);
  }
});

it('requires the merge delta as well as the feature delta', () => {
  const { target, basis, current } = history(true);
  expect(() => verifyMergeHistory(cwd, target, basis, current)).toThrow(/landed paths/);
});

it('expands project-relative globs in an isolated index and reads unmodified bytes', () => {
  const bytes = Buffer.from([255, 0, 10, 0, 13]);
  put('lib/one.ts', bytes);
  put('lib/deep/two.ts', '');
  put('bin', 'executable');
  writeFileSync(path.join(root, 'outside'), 'ignored');
  git('add', '.');
  git('update-index', '--chmod=+x', 'project/bin');
  git('commit', '-qm', 'historical');
  const oid = git('rev-parse', 'HEAD');
  put('lib/one.ts', 'later');
  put('lib/new.ts', 'later');
  commit();
  git('config', 'hook.fixture.command', 'echo hook > ran');
  git('config', 'hook.fixture.event', 'post-index-change');
  const before = imageOf(root);
  const directories = readdirSync(temp);
  vi.stubEnv('GIT_INDEX_FILE', path.join(root, 'other-index'));
  vi.stubEnv('GIT_LITERAL_PATHSPECS', '1');
  const value = withHistoricalTree(cwd, oid, tree => {
    expect([...tree.entries.keys()]).toEqual(['bin', 'lib/deep/two.ts', 'lib/one.ts', 'old']);
    expect(tree.entries.get('bin')?.mode).toBe('100755');
    expect(tree.glob([':(glob)lib/**/*.ts'])).toEqual(['lib/deep/two.ts', 'lib/one.ts']);
    expect(tree.glob([':(glob)lib/*.ts'])).toEqual(['lib/one.ts']);
    tree.prefetch?.(['lib/one.ts', 'lib/deep/two.ts', 'lib/new.ts']);
    expect(tree.read('lib/deep/two.ts')).toEqual(Buffer.alloc(0));
    expect(tree.read('lib/new.ts')).toBeUndefined();
    expect(tree.read('bin')?.toString()).toBe('executable');
    return tree.read('lib/one.ts');
  });
  expect(value).toEqual(bytes);
  expect(imageOf(root)).toEqual(before);
  expect(readdirSync(temp)).toEqual(directories);
});

it('refuses symlinks, checkout transformations and missing objects and cleans up on failure', () => {
  symlinkSync('old', path.join(cwd, 'link'));
  put('.gitattributes', 'old eol=crlf\n');
  const oid = commit();
  const before = imageOf(root);
  const directories = readdirSync(temp);
  expect(() => withHistoricalTree(cwd, oid, tree => tree.read('link'))).toThrow(/mode|symlink/);
  expect(() => withHistoricalTree(cwd, oid, tree => tree.read('old'))).toThrow(/conversion/);
  expect(() => withHistoricalTree(cwd, '1'.repeat(oid.length), () => 'bad')).toThrow();
  expect(() => withHistoricalTree(cwd, '--help', () => 'bad')).toThrow(/full/);
  expect(readdirSync(temp)).toEqual(directories);
  expect(imageOf(root)).toEqual(before);
});

it('refuses unexpanded gitlinks', () => {
  const head = git('rev-parse', 'HEAD');
  git('update-index', '--add', '--cacheinfo', '160000', head, 'project/vendor');
  git('commit', '-qm', 'submodule');
  expect(() => withHistoricalTree(cwd, git('rev-parse', 'HEAD'), () => 'bad')).toThrow(/gitlink/);
});

it.each(['.gitattributes', 'project/nested/.gitattributes'])('refuses missing historical %s blobs', file => {
  put('nested/file', 'text\n');
  writeFileSync(path.join(root, file), '* eol=crlf\n');
  const oid = commit();
  const blob = git('rev-parse', oid + ':' + file);
  renameSync(path.join(root, '.git/objects', blob.slice(0, 2), blob.slice(2)), path.join(root, 'hidden'));
  expect(() => withHistoricalTree(cwd, oid, tree => tree.read('nested/file'))).toThrow(/attribute/i);
});

it('refuses ambiguous historical lookups instead of silently detecting another command', () => {
  put('cargo.toml', 'manifest');
  put('pyproject.toml', 'manifest');
  const oid = commit();
  expect(() => withHistoricalTree(cwd, oid, tree => tree.read('Cargo.toml'))).toThrow(/ambiguous/i);
});

it.each(['autocrlf', 'info', 'global'])('rejects external checkout conversions from %s', source => {
  const oid = git('rev-parse', 'HEAD');
  if (source === 'autocrlf') git('config', 'core.autocrlf', 'true');
  else {
    const file = path.join(root, source === 'info' ? '.git/info/attributes' : 'external-attributes');
    writeFileSync(file, 'project/old eol=crlf\n');
    if (source === 'global') git('config', 'core.attributesFile', file);
  }
  const before = imageOf(root);
  expect(() => withHistoricalTree(cwd, oid, tree => tree.read('old'))).toThrow(/conversion/i);
  expect(imageOf(root)).toEqual(before);
});

it.each(['local', 'environment'])('respects %s checkout settings under GIT_CONFIG', source => {
  const oid = git('rev-parse', 'HEAD');
  if (source === 'local') git('config', 'core.autocrlf', 'true');
  else {
    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', 'core.autocrlf');
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'true');
  }
  vi.stubEnv('GIT_CONFIG', os.devNull);
  expect(git('config', '--get', '--default=false', 'core.autocrlf')).toBe('false');
  expect(() => withHistoricalTree(cwd, oid, tree => tree.read('old'))).toThrow(/conversion/i);
  expect(process.env.GIT_CONFIG).toBe(os.devNull);
});
