import { afterEach, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gitIn } from '../helpers/git-fixture.js';
import { recordCleanReview } from '../helpers/review.js';
import { execute as check } from '../../src/services/check.service.js';
import { readChangeMetadata } from '../../src/lib/change-metadata.js';

vi.setConfig({ testTimeout: 60_000 });
let cwd: string;
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

const statusLines = [
  'In-progress changes (deterministic routing from _status-lifecycle.md)',
  '',
  '● x  [full]',
  '  status:  implemented (completed station: implement)',
  '  review:  prefix=2 · #1 full (in_loop=1, required)',
  '  Premise: legacy — Structural validation only: source identity and evidence truth are not independently verified; reproduction steps are not executed.',
  '  legacy change: no premise_version; Premise readiness was not verified',
  '  next:    prospec-verify',
  '  action:  invoke skill prospec-verify — load it the way this host loads skills, before executing station checks',
  '  context: the next step starts from this output and the change\'s artifacts; a new context is preferred when moving on from another station',
  '  gate:    grade S or A required (no FAIL, ≤ 2 WARN); `prospec verify record` adjudicates machine dimensions from `prospec check` — follow its current assessment, refusal and remediation',
  '  reason:  [VERIFY_PENDING] review_provenance recorded — verify is the next station',
  ''
];

// The review digests, and the test digests of the two explicit rows, are the ones 2.14.1 writes
// for these fixtures; only the unset row's test digest follows the default exclusion.
it.each([
  [undefined, '3b705d1a67bd593000f393bbb867562f29849c4868b7cbb086a54961cd390389',
    '71ceb3bf0efaa7e86e48bec4c5ba5014ecbb7695323a0afbcdc4961f31401630'],
  [false, 'e54fdb75b42f426c7e0a776d7510ca8e4c821d02a0c2805e58f3cceb4034fffd',
    'e54fdb75b42f426c7e0a776d7510ca8e4c821d02a0c2805e58f3cceb4034fffd'],
  [true, 'f0b0540494f77fd82da783b7be5a1fe5efc26acf6336ecb747e38236306dd111',
    '14741972a043c954a4606fc1a2b545b4c84bd6c333779a7bf4d30757405fe949'],
] as const)('preserves 2.13 repository evidence and status, exclude Knowledge %s', async (knowledge, review, test) => {
  cwd = mkdtempSync(path.join(os.tmpdir(), 'evidence-contract-'));
  const git = (...args: string[]) => gitIn(cwd, ...args);
  const metadataFile = '.prospec/changes/x/metadata.yaml';
  function write(file: string, text: string) {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), text);
  }
  git('init', '-q', '-b', 'trunk');
  write('.prospec.yaml', 'version: "1.0"\nproject:\n  name: fixture\ntech_stack:\n  test_command: node suite.cjs\n' +
    (knowledge === undefined ? '' : `test_evidence:\n  exclude_knowledge: ${knowledge}\n`));
  write('suite.cjs', "require('fs').appendFileSync('.prospec/runs','x')");
  write('prospec/CONSTITUTION.md', '# Constitution\n\n## Principles\n\n### [MUST] Tests\n\n**Description**: Test the behavior.\n\n**Verify**: Tests pass.\n');
  write(metadataFile, 'name: x\ncreated_at: "2026-09-05"\nstatus: implemented\nscale: full\nrelated_modules: []\n');
  write('.prospec/changes/x/delta-spec.md', '# Delta Spec\n\n## ADDED\n');
  write('.prospec/changes/x/tasks.md', '- [x] T1 Implement fixture behavior\n');
  write('other', 'one');
  git('add', '.');
  git('commit', '-qm', 'base');
  git('switch', '-qc', 'feature');
  write('feature', 'one');
  git('add', 'feature');
  git('commit', '-qm', 'feature');

  const run = () => check({ cwd, change: 'x', recordTests: true });
  await run();
  await recordCleanReview(cwd, 'x');
  const meta = readChangeMetadata(path.join(cwd, metadataFile), 'x').metadata;
  expect(meta.review_provenance).toMatchObject({ fingerprint_version: 'snapshot-v2', scope: 'repository-inputs-v2', digest: review });
  expect(meta.test_provenance).toMatchObject({ digest: test,
    scope: knowledge === false ? 'repository-inputs-v2' : 'repository-inputs-without-knowledge-v1' });
  expect(meta.test_attempt).not.toHaveProperty('scope_digest');
  const output = execFileSync(process.execPath, [path.resolve('dist/cli/index.js'), 'status'], {
    cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: undefined },
  });
  expect(output.split(/\r?\n/)).toEqual(statusLines);
  git('commit', '--allow-empty', '-qm', 'equivalent');
  for (const status of ['pass', 'fail']) {
    const result = await check({ cwd });
    if (result.kind !== 'report') throw new Error('missing report');
    for (const id of ['review-provenance', 'test-provenance']) {
      expect(result.report.structural.checks.find(c => c.id === id)?.status).toBe(status);
      if (status === 'fail') expect(result.report.structural.findings.find(f => f.check === id)?.detail).toMatch(/^stale /);
    }
    write('other', 'changed');
  }
  await run();
  expect(readFileSync(path.join(cwd, '.prospec/runs'), 'utf8')).toBe('xx');
});
