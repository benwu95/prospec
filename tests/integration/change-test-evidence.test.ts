import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gitIn } from '../helpers/git-fixture.js';
import { mergeCleanReview, recordCleanReview } from '../helpers/review.js';
import { execute as check } from '../../src/services/check.service.js';
import { execute as implement } from '../../src/services/change-status.service.js';
import { execute as verify } from '../../src/services/verify-record.service.js';
import { execute as context } from '../../src/services/verify-context.service.js';
import { execute as archive } from '../../src/services/archive.service.js';
import { execute as status } from '../../src/services/status.service.js';
import { readChangeMetadata } from '../../src/lib/change-metadata.js';
import { assessCurrentTestEvidence } from '../../src/lib/drift-assessment.js';
import { adjudicateChangeCheck } from '../../src/lib/change-gate.js';
import type { QualityDimension } from '../../src/types/change.js';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 30_000 });
let cwd: string;
const git = (...args: string[]) => gitIn(cwd, ...args);
const read = (file: string) => readFileSync(path.join(cwd, file), 'utf8');
function write(file: string, text: string) {
  mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  writeFileSync(path.join(cwd, file), text);
}
const target = () => ({ cwd, change: 'x', quiet: true });
const metadataFile = '.prospec/changes/x/metadata.yaml';
const metadata = () => readChangeMetadata(path.join(cwd, metadataFile), 'x').metadata;
const runs = () => read('.prospec/runs').length;
const suite = () => check({ ...target(), recordTests: true });
const grade = () => verify({ ...target(), warnings: [], judgmentDimensions:
  ['delta-spec-compliance', 'constitution', 'design'].map((name): QualityDimension =>
    ({ name, result: name === 'design' ? 'not-applicable' : 'PASS', graded_by: 'fresh-subagent' })) });
const preview = () => archive({ cwd, names: ['x'], dryRun: true });
async function report() {
  const result = await check({ cwd });
  if (result.kind !== 'report') throw new Error('expected a drift report');
  return result.report;
}
async function verdicts() {
  const current = await report();
  return (['review-provenance', 'test-provenance'] as const).map(id => adjudicateChangeCheck(current, id, 'x').status);
}
function sync(file: string) {
  git('switch', '-q', 'trunk');
  write(file, 'upstream');
  git('add', file);
  git('commit', '-qm', 'sync');
  git('switch', '-q', 'feature');
  git('merge', '-q', '--no-edit', 'trunk');
}
beforeEach(() => {
  cwd = mkdtempSync(path.join(os.tmpdir(), 'change-policy-'));
  git('init', '-q', '-b', 'trunk');
  write('.prospec.yaml', 'version: "1.0"\nproject:\n  name: fixture\ntech_stack:\n  test_command: node suite.cjs\n' +
    'test_evidence:\n  scope: change\n  base: refs/heads/trunk\n  dependencies: [suite.cjs, shared]\n');
  write('suite.cjs', "require('fs').appendFileSync('.prospec/runs','x')");
  write('prospec/CONSTITUTION.md', '# Constitution\n\n## Principles\n\n### [MUST] Tests\n\n**Description**: Test behavior.\n\n**Verify**: Tests pass.\n');
  write(metadataFile, 'name: x\ncreated_at: "2026-09-05"\nstatus: tasks\nscale: full\nrelated_modules: []\n' +
    'quality_log: [{ skill: prospec-tasks, date: "2026-09-05", result: PASS, warnings: [], verifier_verdict: PASS }]\n');
  write('.prospec/changes/x/proposal.md', '# Proposal\n\n## User Stories\n\n### US-1: Fixture\n');
  write('.prospec/changes/x/delta-spec.md', '# Delta Spec\n\n## ADDED\n');
  write('.prospec/changes/x/tasks.md', '- [x] T1 Implement fixture behavior\n');
  write('other', 'one');
  write('shared', 'one');
  git('add', '.');
  git('commit', '-qm', 'base');
  git('switch', '-qc', 'feature');
  write('feature', 'one');
  git('add', 'feature');
  git('commit', '-qm', 'feature');
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

async function certify() {
  expect(await suite()).toMatchObject({ recorded: true, exitCode: 0 });
  expect((await implement({ ...target(), to: 'implemented' })).testGate?.verdict).toBe('pass');
  await recordCleanReview(cwd, 'x');
}

it('reuses one run through unrelated sync, review replay, new grading context and actual archive', async () => {
  await certify();
  const { test_provenance: test, review_provenance: review, test_attempt: attempt } = metadata();
  const proof = { scope: 'change-inputs-v1', scope_digest: expect.stringMatching(/^[a-f0-9]{64}$/) };
  expect(review).toMatchObject({ ...proof, fingerprint_version: 'change-review-v1' });
  expect(test).toMatchObject({ ...proof, fingerprint_version: 'change-test-v1',
    test_policy: { version: 2, scope_digest: review?.scope_digest } });
  expect(attempt).toMatchObject({ ...proof, id: test?.attempt_id, scope_digest: review?.scope_digest });
  expect(review?.digest).not.toBe(test?.digest);
  const first = await context(target());
  const fence = await assessCurrentTestEvidence(cwd, 'x');
  sync('other');
  expect(fence.recheck()).toBe(false);
  expect(await verdicts()).toEqual(['pass', 'pass']);
  expect(await check({ ...target(), recordReview: true })).toMatchObject({ recorded: true });
  expect((await mergeCleanReview(cwd, 'x')).testGate?.verdict).toBe('pass');
  expect((await mergeCleanReview(cwd, 'x')).replay).toBe(true);
  expect(await check({ ...target(), recordReview: true })).toMatchObject({ recorded: true });
  expect((await context(target())).contextId).not.toBe(first.contextId);
  const graded = await grade();
  expect(graded.grade).toBe('A');
  const dry = await preview();
  expect(dry.refused).toEqual([]);
  for (const result of [await status({ cwd }), graded, dry]) expect(JSON.stringify(result)).toContain('change-inputs-v1');
  expect(metadata().test_attempt).toEqual(attempt);
  expect(metadata().test_provenance).toEqual(test);
  const archived = await archive({ cwd, names: ['x'] });
  expect(archived.archived).toHaveLength(1);
  expect(JSON.stringify(archived)).toContain('change-inputs-v1');
  expect(runs()).toBe(1);
});

it('reuses across unrelated sync at implemented, reruns on demand, and rejects an upstream shared input', async () => {
  await suite();
  sync('other');
  expect((await implement({ ...target(), to: 'implemented' })).testGate?.verdict).toBe('pass');
  expect(runs()).toBe(1);
  await suite();
  await recordCleanReview(cwd, 'x');
  expect((await grade()).grade).toBe('A');
  sync('shared');
  expect(await verdicts()).toEqual(['fail', 'fail']);
  await expect(mergeCleanReview(cwd, 'x')).rejects.toThrow(/stale test/);
  await expect(grade()).rejects.toThrow(/review-provenance/);
  expect((await preview()).refused[0]?.reason).toMatch(/REVIEW_STALE/);
  expect(runs()).toBe(2);
});

it('keeps scoped runs review-only and reuses only full runs under the change policy', async () => {
  write('.prospec.yaml', read('.prospec.yaml') + '  scoped_command: node scoped.cjs\n  reuse_full_run: true\n');
  write('scoped.cjs', "require('fs').appendFileSync('.prospec/runs','s')");
  git('add', '.prospec.yaml', 'scoped.cjs');
  git('commit', '-qm', 'configure both test tiers');
  const scoped = () => check({ ...target(), recordTests: true, scoped: true });
  expect(await scoped()).toMatchObject({ recorded: true, tier: 'scoped', exitCode: 0 });
  await expect(implement({ ...target(), to: 'implemented' })).rejects.toThrow(/scoped test run .* requires a full run/);

  await certify();
  const full = metadata().test_provenance;
  expect(full?.scope_digest).toMatch(/^[a-f0-9]{64}$/);
  sync('other');
  expect(await grade()).toMatchObject({ grade: 'A', testReuse: {
    attempt_id: full?.attempt_id, test_policy: { version: 2, scope_digest: full?.scope_digest },
  } });
  write('feature', 'two');
  const stale = await report();
  expect(adjudicateChangeCheck(stale, 'test-provenance', 'x').status).toBe('fail');
  expect(stale.test_evidence?.x).toBeUndefined();
  git('restore', 'feature');

  expect(await scoped()).toMatchObject({ recorded: true, tier: 'scoped', exitCode: 0 });
  const proof = { tier: 'scoped', scope: 'change-inputs-v1', scope_digest: full?.scope_digest };
  expect(metadata().test_attempt).toMatchObject(proof);
  expect(metadata().test_provenance).toMatchObject(proof);
  const { testGate } = await mergeCleanReview(cwd, 'x');
  expect(testGate).toMatchObject({ verdict: 'pass', tier: 'scoped' });
  expect(testGate?.reuse).toBeUndefined();
  expect(metadata().review_provenance).toBeUndefined();
  expect(metadata().delta_spec_provenance).toBeUndefined();
  await expect(grade()).rejects.toThrow(/review-provenance/);
  expect(await check({ ...target(), recordReview: true })).toMatchObject({ recorded: true });
  expect((await preview()).refused[0]?.reason).toMatch(/TESTS_STALE/);
  const graded = await grade();
  expect(graded.dimensions.find(d => d.name === 'tests')?.result).toBe('FAIL');
  expect(graded.testReuse).toBeUndefined();
  expect(read('.prospec/runs')).toBe('sxs');
});

it('isolates an unresolved sibling but includes new staged paths in the shared diff', async () => {
  await certify();
  write('.prospec/changes/y/metadata.yaml', read(metadataFile).replace('name: x', 'name: y').replace('related_modules: []', 'related_modules: [missing]'));
  expect(await verdicts()).toEqual(['pass', 'pass']);
  const current = await report();
  for (const id of ['review-provenance', 'test-provenance'] as const) {
    expect(adjudicateChangeCheck(current, id, 'y').status).toBe('fail');
    expect(current.structural.findings.find(f => f.check === id)?.detail).toMatch(/module/i);
  }
  write('added', 'new');
  git('add', 'added');
  expect(await verdicts()).toEqual(['fail', 'fail']);
  const moved = await report();
  for (const id of ['review-provenance', 'test-provenance'] as const) {
    const finding = moved.structural.findings.find(f => f.check === id && f.source_path.includes('/x/'));
    expect(finding?.detail).toContain('git status --porcelain --untracked-files=all');
  }
  git('commit', '-qm', 'new input');
  expect(await verdicts()).toEqual(['fail', 'fail']);
  expect(runs()).toBe(1);
});

it('refuses a changed module declaration and a review receipt bound to the old selection', async () => {
  write('prospec/ai-knowledge/module-map.yaml', 'modules:\n  - name: core\n    paths: [feature]\n    keywords: []\n');
  git('add', 'prospec');
  await certify();
  write(metadataFile, read(metadataFile).replace('related_modules: []', 'related_modules: [core]'));
  expect(await verdicts()).toEqual(['fail', 'fail']);
  expect(await suite()).toMatchObject({ recorded: true });
  await expect(check({ ...target(), recordReview: true })).rejects.toThrow(/matching PASS/);
  expect(runs()).toBe(2);
});

it('never revives success after a failed run or certifies mutation outside scope during execution', async () => {
  await certify();
  write('suite.cjs', read('suite.cjs') + ";require('fs').writeFileSync('other','during');process.exit(7)");
  expect(await suite()).toMatchObject({ recorded: true, exitCode: 7, treeChangedDuringRun: true });
  git('restore', 'suite.cjs', 'other');
  expect((await assessCurrentTestEvidence(cwd, 'x')).decision).toMatchObject({ verdict: 'refuse', knownFailure: true });
  write('suite.cjs', read('suite.cjs') + ";require('fs').writeFileSync('other','during')");
  expect(await suite()).toMatchObject({ recorded: false, treeChangedDuringRun: true });
  expect(metadata().test_provenance?.exit_code).toBe(7);
  expect(runs()).toBe(3);
});

it('reports changed scoped inputs under an unchanged command', async () => {
  write('suite.cjs', read('suite.cjs') + ";require('fs').writeFileSync('shared','during')");
  const reason = expect.stringContaining('git status --porcelain --untracked-files=all');
  expect(await suite()).toMatchObject({ recorded: false, reason });
  expect(metadata().test_attempt).toMatchObject({ outcome: 'unprovable', reason });
});

it('keeps the scope trace of the before digest without a test command', async () => {
  write('.prospec.yaml', read('.prospec.yaml').replace('  test_command: node suite.cjs', '  language: typescript'));
  expect(await suite()).toMatchObject({ recorded: false });
  const attempt = metadata().test_attempt;
  expect(attempt).toMatchObject({
    outcome: 'unavailable', before_digest: expect.any(String),
    fingerprint_version: 'change-test-v1', scope: 'change-inputs-v1', scope_digest: expect.any(String),
    test_policy: { version: 2, scope_digest: attempt?.scope_digest },
  });
});

it('reports a missing dependency after the suite without a stale input hint', async () => {
  write('suite.cjs', read('suite.cjs') + ";require('fs').unlinkSync('shared')");
  const reason = expect.stringContaining('Missing dependency file: shared');
  expect(await suite()).toMatchObject({ recorded: false, reason });
  expect(metadata().test_attempt).toMatchObject({ outcome: 'unprovable', reason });
  expect(metadata().test_attempt?.reason).not.toContain('git status');
});
