import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse, stringify } from 'yaml';
import { gitIn, imageOf } from '../helpers/git-fixture.js';
import { adjudicateChangeCheck } from '../../src/lib/change-gate.js';
import { recordCleanReview } from '../helpers/review.js';
import { execute as check } from '../../src/services/check.service.js';
import { execute as verify } from '../../src/services/verify-record.service.js';
import { execute as archive } from '../../src/services/archive.service.js';
import type { QualityDimension } from '../../src/types/change.js';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 30_000 });
let cwd: string;
const git = (...args: string[]) => gitIn(cwd, ...args);
const put = (file: string, content: string) => {
  mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  writeFileSync(path.join(cwd, file), content);
};
const read = (file: string) => readFileSync(path.join(cwd, file), 'utf8');
const meta = '.prospec/changes/x/metadata.yaml';
const policy = 'test_evidence: {scope: change, base: refs/heads/trunk, dependencies: [shared]}';
const target = (name = 'x') => ({ cwd, change: name, quiet: true });
const commit = () => { git('add', '.'); git('commit', '-qm', 'fixture'); };
const head = () => git('rev-parse', 'HEAD');
const options = (oid = head(), names = ['x']) => ({ cwd, names, merged: names.map(name => name + '=' + oid) });
const preview = (oid = head()) => archive({ ...options(oid), dryRun: true });
async function certify(name = 'x', modules = '[]', addition = '') {
  const dir = '.prospec/changes/' + name;
  put(dir + '/metadata.yaml', 'status: implemented\nscale: full\ncreated_at: "2026-09-05"\nrelated_modules: ' + modules + '\nname: ' + name + '\n');
  put(dir + '/tasks.md', '- [x] T1 Implement fixture\n');
  put(dir + '/delta-spec.md', '# Delta Spec\n\n## ADDED\n' + addition);
  expect(await check({ ...target(name), recordTests: true })).toMatchObject({ recorded: true, exitCode: 0 });
  await recordCleanReview(cwd, name);
  const judgmentDimensions = ['delta-spec-compliance', 'constitution', 'design'].map((n): QualityDimension =>
    ({ name: n, result: n === 'design' ? 'not-applicable' : 'PASS', graded_by: 'fresh-subagent' }));
  expect((await verify({ ...target(name), warnings: [], judgmentDimensions })).grade).toBe('A');
}
beforeEach(() => {
  cwd = mkdtempSync(path.join(os.tmpdir(), 'merged-evidence-'));
  git('init', '-q', '-b', 'trunk');
  put('.prospec.yaml', 'version: "1.0"\nproject: {name: sample}\ntech_stack: {test_command: node suite.cjs}\n' + policy + '\n');
  put('.gitignore', '.prospec/\n');
  put('prospec/CONSTITUTION.md', '# Constitution\n\n## Principles\n\n### [MUST] Tests\n\n**Description**: Test.\n\n**Verify**: Tests pass.\n');
  put('suite.cjs', "require('fs').appendFileSync('.prospec/runs','1')");
  put('shared', 'initial');
  put('old', 'removed');
  commit();
  git('switch', '-qc', 'topic');
  git('rm', '-q', 'old');
  put('feature', 'verified');
  git('add', 'feature');
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));
function merge() {
  commit();
  git('switch', '-q', 'trunk');
  put('other', 'unrelated');
  commit();
  git('merge', '--no-ff', '-qm', 'merged', 'topic');
  return head();
}

it.each([false, true])('replays only named archive evidence, delayed=%s', async delayed => {
  await certify();
  const oid = merge();
  if (delayed) { put('other', 'later'); commit(); }
  expect((await archive({ cwd, names: ['x'], dryRun: true })).refused[0]?.reason).toContain('stale review');
  const report = await check({ cwd });
  if (report.kind !== 'report') throw new Error('Expected ordinary drift report');
  for (const id of ['review-provenance', 'test-provenance'] as const) {
    expect(adjudicateChangeCheck(report.report, id, 'x').status).toBe('fail');
  }
  const before = imageOf(path.join(cwd, '.prospec'));
  const index = readFileSync(path.join(cwd, '.git/index'));
  const dry = await preview(oid);
  expect(dry.refused).toEqual([]);
  expect(dry.mergeDecisions?.x).toMatchObject({ target: oid, review: { reused: true }, test: { reused: true } });
  expect(imageOf(path.join(cwd, '.prospec'))).toEqual(before);
  expect(readFileSync(path.join(cwd, '.git/index'))).toEqual(index);
  const actual = await archive(options(oid));
  expect(actual.mergeDecisions).toEqual(dry.mergeDecisions);
  expect(actual.archived).toHaveLength(1);
  expect(read('.prospec/runs')).toBe('1');
});

it.each(['feature', 'conflict', 'squash', 'rebase', 'off-mainline'])('refuses unproved %s history', async kind => {
  await certify();
  if (kind === 'feature') put('feature', 'changed before commit');
  commit();
  git('switch', '-q', 'trunk');
  put(kind === 'conflict' ? 'feature' : 'other', 'upstream');
  commit();
  const base = head();
  if (kind === 'feature') {
    git('merge', '--no-ff', '--no-commit', 'topic');
    put('feature', 'verified');
    commit();
  } else if (kind === 'conflict') {
    expect(() => git('merge', '--no-ff', 'topic')).toThrow();
    put('feature', 'resolution');
    commit();
  } else if (kind === 'squash') {
    git('merge', '--squash', 'topic');
    commit();
  } else if (kind === 'rebase') {
    git('rebase', 'trunk', 'topic');
    git('switch', '-q', 'trunk');
    git('merge', '--ff-only', 'topic');
  } else {
    git('switch', '-qc', 'side');
    git('merge', '--no-ff', '-qm', 'side', 'topic');
    expect(git('rev-parse', 'trunk')).toBe(base);
  }
  const oid = head();
  if (kind === 'conflict') { put('feature', 'verified'); commit(); }
  if (kind === 'off-mainline') git('switch', '-q', 'trunk');
  const result = await preview(oid);
  expect(result.refused).toHaveLength(1);
  const reason = kind === 'feature' ? /^Feature parent:/ : kind === 'conflict' ? /^Merge result:/ : /./;
  for (const key of ['review', 'test'] as const) {
    expect(result.mergeDecisions?.x?.[key]).toMatchObject({ reused: false, reason: expect.stringMatching(reason) });
  }
});

it('refuses later edits, modes, resurrected paths, dependencies and configuration', async () => {
  await certify();
  const oid = merge();
  for (const file of ['feature', 'old', 'shared', '.prospec.yaml', 'other']) {
    put(file, file === '.prospec.yaml' ? read(file) + '\n' : 'changed');
    git('add', file);
    const result = await preview(oid);
    expect(result.refused, file).toHaveLength(1);
    expect(result.mergeDecisions?.x).toMatchObject({ review: { reused: false }, test: { reused: false } });
    git('restore', '--source=HEAD', '--staged', '--worktree', file);
  }
  chmodSync(path.join(cwd, 'feature'), 0o755);
  expect((await preview(oid)).mergeDecisions?.x).toMatchObject({ review: { reused: false }, test: { reused: false } });
});

it('re-expands module globs and detects committed additions and deletions', async () => {
  put('prospec/ai-knowledge/module-map.yaml', 'modules: [{name: core, paths: ["src/**"], keywords: []}]\n');
  put('src/a', 'a');
  commit();
  git('branch', '-f', 'trunk', head());
  put('feature', 'change');
  await certify('x', '[core]');
  const oid = merge();
  expect((await preview(oid)).mergeDecisions?.x?.review.reused).toBe(true);
  put('src/b', 'b');
  commit();
  expect((await preview(oid)).mergeDecisions?.x).toMatchObject({ review: { reused: false }, test: { reused: false } });
  git('rm', 'src/a', 'src/b');
  commit();
  expect((await preview(oid)).mergeDecisions?.x).toMatchObject({ review: { reused: false }, test: { reused: false } });
});

it('keeps independent blockers, missing proofs, scoped runs and failed attempts separate', async () => {
  await certify();
  const oid = merge();
  const baseline = read(meta);
  for (const kind of ['review', 'test']) {
    const record = parse(baseline);
    delete record[kind + '_provenance'].merge_proof;
    put(meta, stringify(record));
    const dry = await preview(oid);
    expect(dry.refused).toHaveLength(1);
    expect(dry.mergeDecisions?.x).toMatchObject({ review: { reused: kind !== 'review' }, test: { reused: kind !== 'test' } });
  }
  for (const failure of ['scoped', 'failed']) {
    const record = parse(baseline);
    if (failure === 'scoped') record.test_provenance.tier = record.test_attempt.tier = 'scoped';
    else record.test_attempt = { id: 'newer', outcome: 'failed', exit_code: 1 };
    put(meta, stringify(record));
    const dry = await preview(oid);
    expect(dry.refused).toHaveLength(1);
    expect(dry.mergeDecisions?.x?.test.reused).toBe(false);
  }
  put(meta, baseline);
  put('.prospec/changes/x/delta-spec.md', '# Edited after verification\n');
  const actual = await archive(options(oid));
  expect(actual.refused[0]?.reason).toContain('DELTA_SPEC_STALE');
  expect(actual.mergeDecisions?.x?.review.reused).toBe(true);
  expect(read(meta)).toBe(baseline);
});

it.each(['repository', 'change'])('carries no merge proof under %s scope with reuse off', async scope => {
  const off = policy.replace('}', ', reuse_after_merge: false}');
  expect(off).not.toBe(policy);
  put('.prospec.yaml', read('.prospec.yaml').replace(policy, scope === 'repository' ? '' : off));
  await certify();
  expect(read(meta)).not.toContain('merge_proof');
  const oid = merge();
  const dry = await preview(oid);
  expect(dry.refused).toEqual((await archive({ cwd, names: ['x'], dryRun: true })).refused);
  expect(dry.refused).toHaveLength(1);
  expect(dry.mergeDecisions?.x?.review.reused).toBe(false);
});

it('adjudicates named batch members separately', async () => {
  await certify();
  await certify('y');
  const oid = merge();
  const input = options(oid, ['x', 'y']);
  expect((await archive({ ...input, dryRun: true })).refused).toEqual([]);
  const record = parse(read(meta));
  delete record.review_provenance.merge_proof;
  put(meta, stringify(record));
  const actual = await archive(input);
  expect(actual.refused.map(item => item.name)).toEqual(['x']);
  expect(actual.archived.map(item => item.name)).toEqual(['y']);
  expect(actual.mergeDecisions?.y?.test.reused).toBe(true);
});

it.each(['', ', reuse_after_merge: true'])('publishes distinct review and full test proofs alongside their accepted records, key "%s"', async key => {
  put('.prospec.yaml', read('.prospec.yaml').replace(policy, policy.replace('}', `${key}}`)));
  await certify();
  const record = parse(read(meta));
  const proof = { version: 1, head: head(), tip: head(), ancestor: head(), paths: [...(key ? ['.prospec.yaml'] : []), 'feature', 'old'] };
  expect(record.review_provenance.merge_proof).toMatchObject(proof);
  expect(record.test_provenance.merge_proof).toMatchObject(proof);
  expect(record.review_provenance.merge_proof.binding).not.toBe(record.test_provenance.merge_proof.binding);
  expect(record.test_provenance.attempt_id).toEqual(record.test_attempt.id);
  expect(record.delta_spec_provenance.digest).toBeTruthy();
  put('suite.cjs', 'process.exit(1)');
  expect(await check({ ...target(), recordTests: true })).toMatchObject({ exitCode: 1 });
  expect(parse(read(meta)).test_provenance.merge_proof).toBeUndefined();
});

it.each([false, true])('rechecks separate merges per transfer, earlier tracked write=%s', async writes => {
  if (writes) {
    put('prospec/specs/features/alpha.md', '# Alpha\n\n## Requirements\n\n## Change History\n');
    git('add', 'prospec/specs/features/alpha.md');
  }
  await certify('x', '[]', writes ? '\n### REQ-LIB-001: Helper\n\n**Feature:** alpha\n**Story:** US-1\n\n**Spec:**\nNew behavior.\n' : '');
  const first = merge();
  git('switch', '-qc', 'second');
  put('second', 'new feature');
  git('add', 'second');
  await certify('y');
  commit();
  git('switch', '-q', 'trunk');
  git('merge', '--no-ff', '-qm', 'second', 'second');
  const input = { cwd, names: ['x', 'y'], merged: ['x=' + first, 'y=' + head()] };
  const dry = await archive({ ...input, dryRun: true });
  expect(dry.refused).toEqual([]);
  expect(dry.archived).toHaveLength(2);
  const actual = await archive(input);
  expect(actual.archived.map(item => item.name)).toEqual(writes ? ['x'] : ['x', 'y']);
  expect(actual.mergeDecisions?.y?.test.reused).toBe(!writes);
  expect(actual.refused.map(item => item.name)).toEqual(writes ? ['y'] : []);
});
