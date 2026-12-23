import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { symlinkSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { recordCleanReview } from '../helpers/review.js';
import { execute as check } from '../../src/services/check.service.js';
import { execute as verify } from '../../src/services/verify-record.service.js';
import { execute as status } from '../../src/services/status.service.js';
import { execute as archive } from '../../src/services/archive.service.js';
import { execute as changeStatus } from '../../src/services/change-status.service.js';
import { execute as reviewMerge } from '../../src/services/review-merge.service.js';
import { PrerequisiteError, TestGateError } from '../../src/types/errors.js';
import { INDEX_INPUTS_HINT } from '../../src/lib/drift-checker.js';
import { readChangeMetadata } from '../../src/lib/change-metadata.js';
import { parseReviewDocument, parseReviewMetricsStrict } from '../../src/lib/review-merge.js';
import type { QualityDimension } from '../../src/types/change.js';
import type { ReviewFinding } from '../../src/types/station.js';
vi.setConfig({ testTimeout: 30_000 });
let root: string;
const write = (name: string, text: string) => { mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); writeFileSync(path.join(root, name), text); };
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
const judgment = (fail: string[] = []): QualityDimension[] => ['delta-spec-compliance', 'constitution', 'design'].map((name) => ({ name, result: fail.includes(name) ? 'FAIL' : name === 'design' ? 'not-applicable' : 'PASS', graded_by: 'fresh-subagent' }));
const record = (fail: string[] = [], warnings: string[] = []) => verify({ cwd: root, change: 'x', quiet: true, judgmentDimensions: judgment(fail), warnings });
const bytes = (): Record<string, string> => Object.fromEntries(readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !path.join(e.parentPath, e.name).includes(`${path.sep}.git${path.sep}`)).map((e) => [path.relative(root, path.join(e.parentPath, e.name)), readFileSync(path.join(e.parentPath, e.name)).toString('base64')]));
beforeEach(async () => {
  root = mkdtempSync(path.join(os.tmpdir(), 'evidence-lifecycle-'));
  git('init', '-q'); git('config', 'user.name', 'test'); git('config', 'user.email', 'test@example.com');
  write('.prospec.yaml', `version: "1.0"\nproject:\n  name: fixture\ntech_stack:\n  test_command: ${process.execPath} suite.cjs\ntest_evidence:\n  exclude_knowledge: false\n  reuse_full_run: false\n`);
  write('suite.cjs', "const fs=require('fs');const p='.prospec/suite-count';fs.writeFileSync(p,String(Number(fs.existsSync(p)?fs.readFileSync(p,'utf8'):0)+1));");
  write('prospec/CONSTITUTION.md', '# Constitution\n\n## Principles\n\n### [MUST] Tests\n\n**Description**: Test the behavior.\n\n**Verify**: Tests pass.\n');
  write('.prospec/changes/x/metadata.yaml', 'name: x\ncreated_at: "2026-09-05"\nstatus: implemented\nscale: full\nrelated_modules: []\n');
  write('.prospec/changes/x/delta-spec.md', '# Delta Spec\n\n## ADDED\n');
  write('.prospec/changes/x/tasks.md', '- [x] T1 Implement fixture behavior\n');
  git('add', '.'); git('commit', '-qm', 'fixture');
  await check({ cwd: root, change: 'x', recordTests: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
describe('live evidence consumers', () => {
  beforeEach(() => recordCleanReview(root, 'x'));
  it('deduplicates stale evidence per change and keeps missing evidence distinct in a read-only preview', async () => {
    expect((await record()).grade).toBe('A');
    write('.prospec/changes/y/metadata.yaml', 'name: y\ncreated_at: "2026-09-05"\nstatus: verified\nscale: full\nrelated_modules: []\n');
    write('.prospec/changes/y/tasks.md', '- [x] T1 Ready\n');
    write('.prospec/changes/x/delta-spec.md', '# Changed delta\n');
    write('suite.cjs', '// updated\n');
    const before = bytes();
    const result = await archive({ cwd: root, pending: true, dryRun: true });
    expect(bytes()).toEqual(before);
    expect(result.refused.find(item => item.name === 'y')?.reason).toMatch(/no review recorded/);
    expect(result.refused.find(item => item.name === 'x')?.reason).toMatch(/stale review/);
    expect(result.batch).toMatchObject({ total: 2, blocked: 2, stale: 1 });
    write('.prospec/changes/y/delta-spec.md', '# Delta Spec\n');
    const missing = (await archive({ cwd: root, pending: true, dryRun: true })).refused.find(item => item.name === 'y');
    expect(missing?.reason).toContain('no delta-spec baseline');
    expect(missing?.reason).not.toContain('changed since its recorded baseline');
  });

  it('archives an independent target despite a sibling with dangling core input', async () => {
    expect((await record()).grade).toBe('A');
    write('.prospec/changes/y/metadata.yaml', 'name: y\nstatus: verified\nscale: full\n');
    symlinkSync('missing', path.join(root, '.prospec/changes/y/tasks.md'));
    const result = await archive({ cwd: root, names: ['x', 'y'] });
    expect(result.refused.find(item => item.name === 'y')?.reason).toMatch(/tasks.md.*regular file/);
    expect(result.archived.map(item => item.name)).toEqual(['x']);
  });

  it('rechecks the second target after the first changes a tracked Feature Spec', async () => {
    write('prospec/specs/features/alpha.md', '# Alpha\n\n## Requirements\n\n## Change History\n');
    git('add', 'prospec/specs/features/alpha.md');
    write('.prospec/changes/x/delta-spec.md', '# Delta Spec\n\n## ADDED\n\n### REQ-LIB-001: Helper\n\n**Feature:** alpha\n**Story:** US-1\n\n**Spec:**\nNew behavior.\n');
    await check({ cwd: root, change: 'x', recordTests: true });
    await recordCleanReview(root, 'x');
    expect((await record()).grade).toBe('A');
    write('.prospec/changes/y/metadata.yaml', 'name: y\ncreated_at: "2026-09-05"\nstatus: implemented\nscale: full\nrelated_modules: []\n');
    write('.prospec/changes/y/delta-spec.md', '# Delta Spec\n\n## ADDED\n');
    write('.prospec/changes/y/tasks.md', '- [x] T1 Ready\n');
    await check({ cwd: root, change: 'y', recordTests: true });
    await recordCleanReview(root, 'y');
    await verify({ cwd: root, change: 'y', quiet: true, warnings: [], judgmentDimensions: judgment() });
    const before = bytes();
    const preview = await archive({ cwd: root, pending: true, dryRun: true });
    expect(preview.refused).toEqual([]);
    expect(preview.archived).toHaveLength(2);
    expect(bytes()).toEqual(before);
    const result = await archive({ cwd: root, names: ['x', 'y'] });
    expect(result.archived.map(item => item.name)).toEqual(['x']);
    expect(result.refused[0]?.reason).toMatch(/stale review/);
    expect(bytes()['.prospec/changes/y/metadata.yaml']).toEqual(before['.prospec/changes/y/metadata.yaml']);
    expect(result.batch?.items.find(item => item.name === 'y')).toMatchObject({ changed: true, stale: true });
  });

  it('records from live inputs without a saved report', async () => {
    expect((await record()).grade).toBe('A');
  });
  it('keeps local files outside evidence until staged, then requires real revalidation', async () => {
    expect((await record()).grade).toBe('A');
    write('noise.log', 'local only\n');
    const unchanged = await check({ cwd: root });
    if (unchanged.kind !== 'report') throw new Error('expected a report');
    for (const id of ['review-provenance', 'test-provenance']) {
      expect(unchanged.report.structural.checks.find((c) => c.id === id)?.status).toBe('pass');
    }
    git('add', 'noise.log');
    const stale = await check({ cwd: root });
    if (stale.kind !== 'report') throw new Error('expected a report');
    for (const id of ['review-provenance', 'test-provenance']) {
      expect(stale.report.structural.findings.find((f) => f.check === id)?.detail).toContain(INDEX_INPUTS_HINT);
    }
    const refusal = await archive({ cwd: root, names: ['x'], dryRun: true });
    expect(refusal.refused[0]!.reason.split(INDEX_INPUTS_HINT)).toHaveLength(2);
    await check({ cwd: root, change: 'x', recordTests: true });
    await recordCleanReview(root, 'x');
    const current = await check({ cwd: root });
    if (current.kind !== 'report') throw new Error('expected a report');
    for (const id of ['review-provenance', 'test-provenance']) {
      expect(current.report.structural.checks.find((c) => c.id === id)?.status).toBe('pass');
    }
  });
  it.each(['B', 'C', 'D'])('refuses archive after normal re-verify grade %s even with an older passing report', async (grade) => {
    expect((await record()).grade).toBe('A');
    await check({ cwd: root, json: true });
    const result = grade === 'B' ? await record([], ['one', 'two', 'three']) : await record(grade === 'C' ? ['delta-spec-compliance'] : ['delta-spec-compliance', 'constitution', 'design']);
    expect(result.grade).toBe(grade);
    const before = bytes();
    for (const dryRun of [true, false]) {
      const refusal = await archive({ cwd: root, names: ['x'], dryRun });
      expect(refusal.refused).toHaveLength(1); expect(bytes()).toEqual(before);
    }
  });
  it('uses current task facts and never writes on archive refusal', async () => {
    await record(); await check({ cwd: root, json: true });
    write('.prospec/changes/x/tasks.md', '- [ ] T1 Implement fixture behavior\n');
    const before = bytes();
    for (const dryRun of [true, false]) {
      expect((await archive({ cwd: root, names: ['x'], dryRun })).refused).toHaveLength(1);
      expect(bytes()).toEqual(before);
    }
  });
  it('archives after an equivalent commit without an extra suite invocation', async () => {
    await record(); git('add', '.'); git('commit', '-qm', 'equivalent inputs');
    const count = readFileSync(path.join(root, '.prospec/suite-count'), 'utf8');
    const result = await archive({ cwd: root, names: ['x'] });
    expect(result.refused).toEqual([]); expect(result.archived).toHaveLength(1);
    expect(readFileSync(path.join(root, '.prospec/suite-count'), 'utf8')).toBe(count);
  });
});

it.each(['delta', 'review provenance', 'test provenance'])('refuses current %s mutation despite an older passing report', async (kind) => {
  await recordCleanReview(root, 'x');
  await record(); await check({ cwd: root, json: true });
  if (kind === 'delta') write('.prospec/changes/x/delta-spec.md', '# Changed delta\n');
  else {
    const p = path.join(root, '.prospec/changes/x/metadata.yaml');
    const text = readFileSync(p, 'utf8');
    const key = kind === 'review provenance' ? 'review_provenance:' : 'test_provenance:';
    const start = text.indexOf(key); expect(start).toBeGreaterThanOrEqual(0);
    write('.prospec/changes/x/metadata.yaml', text.slice(0, start) + text.slice(start).replace(/digest: [^\n]+/, 'digest: changed'));
  }
  const before = bytes();
  for (const dryRun of [true, false]) {
    expect((await archive({ cwd: root, names: ['x'], dryRun })).refused).toHaveLength(1);
    expect(bytes()).toEqual(before);
  }
});

it('keeps an already stale finding current across an equivalent history amend (F-265-3)', async () => {
  rmSync(path.join(root, '.prospec/changes/x'), { recursive: true });
  write('src/lib/input.ts', 'export const value = 1;');
  write('prospec/ai-knowledge/modules/lib/README.md', '# Lib\n');
  write('prospec/ai-knowledge/module-map.yaml', 'modules:\n  - name: lib\n    paths: [src/lib]\n    keywords: []\n    last_verified: "2026-09-01T00:00:00Z"\n');
  const dated = (args: string[], date: string) => execFileSync('git', args, { cwd: root, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
  git('add', '.'); dated(['commit', '-qm', 'source'], '2026-09-03T12:00:00Z');
  await check({ cwd: root, json: true });
  const before = await status({ cwd: root });
  expect(before.drift).toMatchObject({ state: 'findings', count: 1 });
  dated(['commit', '--amend', '--no-edit', '--date', '2026-09-04T12:00:00Z'], '2026-09-04T12:00:00Z');
  expect((await status({ cwd: root })).drift).toEqual(before.drift);
});

describe('fresh-test lifecycle gates over real Git evidence (REQ-LIB-080, REQ-LIB-033, REQ-SERVICES-103, REQ-CLI-028)', () => {
  const metadataPath = () => path.join(root, '.prospec/changes/x/metadata.yaml');
  const suiteRuns = () => Number(readFileSync(path.join(root, '.prospec/suite-count'), 'utf8'));
  const backToTasks = () => writeFileSync(metadataPath(), readFileSync(metadataPath(), 'utf8').replace('status: implemented',
    'status: tasks\nquality_log: [{ skill: prospec-tasks, date: "2026-09-05", result: PASS, warnings: [], verifier_verdict: PASS }]'));
  const major: ReviewFinding = { id: 'F-1', location: 'suite.cjs:1', severity: 'major', lens: 'correctness', status: 'open', summary: 'fixture finding' };
  const merge = (findings: ReviewFinding[] = [major], round?: number) => {
    const findingsPath = path.join(root, '.prospec/round.json');
    writeFileSync(findingsPath, JSON.stringify(findings));
    return reviewMerge({ cwd: root, change: 'x', quiet: true, findingsPath, round });
  };
  const review = () => readFileSync(path.join(root, '.prospec/changes/x/review.md'), 'utf8');
  const counts = (round: number) => readChangeMetadata(metadataPath(), 'x').metadata.quality_log
    ?.find(entry => entry.skill === 'prospec-review' && entry.round === round);

  describe('review scope over real Git inputs', () => {
    const certify = () => check({ cwd: root, change: 'x', recordReview: true });

    it.each(['identical inputs', 'a delta-only edit and revert'])('restarts at one after each certification with %s', async (scenario) => {
      const delta = '.prospec/changes/x/delta-spec.md';
      const original = readFileSync(path.join(root, delta), 'utf8');
      const certifications = [];
      const attempts = [];
      for (const round of [1, 2, 3]) {
        if (scenario !== 'identical inputs') write(delta, round === 2 ? original + '\nNew requirement.\n' : original);
        await recordCleanReview(root, 'x');
        const metrics = parseReviewMetricsStrict(review());
        const { review_provenance: certification } = readChangeMetadata(metadataPath(), 'x').metadata;
        expect(metrics.round).toBe(round);
        certifications.push(certification);
        attempts.push(metrics.receipt!.attempt_id);
      }
      expect(new Set(attempts).size).toBe(3);
      expect(certifications.map(c => c?.attempt_id)).toEqual(attempts);
      expect(new Set(certifications.map(c => c?.digest)).size).toBe(1);
      for (const round of [1, 2, 3]) {
        expect(counts(round)?.review_scope).toMatchObject({ mode: 'full', in_loop: 1 });
      }
    });

    it.each(['code', 'delta-spec'])('refuses a same-round correction after changing %s with fresh tests', async (input) => {
      await merge();
      if (input === 'code') {
        write('src/feature.ts', 'export const value = 1;\n');
        git('add', 'src/feature.ts');
        await check({ cwd: root, change: 'x', recordTests: true });
      } else {
        write('.prospec/changes/x/delta-spec.md', '# Changed delta\n');
      }
      const fixed = [{ ...major, status: 'fixed' }];
      const before = [review(), readFileSync(metadataPath())];
      await expect(merge(fixed, 1)).rejects.toBeInstanceOf(PrerequisiteError);
      expect([review(), readFileSync(metadataPath())]).toEqual(before);
      await expect(certify()).rejects.toThrow(/review merge/);
      expect((await merge(fixed, 2)).round.roundNumber).toBe(2);
      expect(await certify()).toMatchObject({ recorded: true });
    });

    it('requires new certification after reopening identical inputs with a major', async () => {
      await recordCleanReview(root, 'x');
      write('.prospec/round.json', JSON.stringify([major]));
      const result = await reviewMerge({ cwd: root, change: 'x', quiet: true, round: 1, maxRounds: 1,
        findingsPath: path.join(root, '.prospec/round.json') });
      expect(result.reviewScope?.major_stop).toBe(true);
      await expect(certify()).rejects.toThrow(/review merge/);
      expect.soft((await status({ cwd: root })).changes[0]?.next).toBe('review');
      await expect(record()).rejects.toThrow(/review-provenance/);
      expect(readChangeMetadata(metadataPath(), 'x').metadata.status).toBe('implemented');
      await merge([{ ...major, status: 'fixed' }], 1);
      expect((await status({ cwd: root })).changes[0]?.next).toBe('review');
      expect(await certify()).toMatchObject({ recorded: true });
      expect((await status({ cwd: root })).changes[0]?.next).toBe('verify');
    });

    it('keeps a carried deferred major at WARN and refuses certification at the limit', async () => {
      await merge([{ ...major, status: 'deferred' }]);
      await merge([], 2);
      await merge([], 3);
      expect(counts(3)).toMatchObject({ result: 'WARN', majors: 0 });
      const before = bytes();
      await expect(certify()).rejects.toThrow(/review merge/);
      expect(bytes()).toEqual(before);
      expect(counts(3)?.review_scope).toMatchObject({ major_stop: true, limit: 3 });
    });

    it('narrows a three-file review to the fix and its unchanged caller in round three', async () => {
      write('prospec/ai-knowledge/module-map.yaml', 'modules: [{ name: lib, paths: [src/lib], keywords: [] }]\n');
      git('add', 'prospec/ai-knowledge/module-map.yaml');
      git('commit', '-qm', 'map');
      write('src/lib/fixed.ts', 'export const parse = (s: string) => s;');
      write('src/lib/caller.ts', "import { parse } from './fixed.js'; export const call = () => parse(' a ');");
      write('src/lib/unrelated.ts', 'export const enabled = true;');
      git('add', 'src');
      const full = () => git('diff', '--cached', '--name-only').toString().trim().split('\n');
      const paths = full();
      expect(paths).toHaveLength(3);
      const finding = { ...major, location: 'src/lib/fixed.ts:1', summary: 'untrimmed input' };
      await check({ cwd: root, change: 'x', recordTests: true });
      for (const round of [1, 2]) expect((await merge([finding], round)).reviewScope?.mode).toBe('full');
      write('src/lib/fixed.ts', 'export const parse = (s: string) => s.trim();');
      git('add', 'src');
      await check({ cwd: root, change: 'x', recordTests: true });
      expect(full()).toEqual(paths);
      const ripple = git('grep', '-l', 'parse(', '--', 'src').toString().trim();
      const focused = ['src/lib/fixed.ts', ripple];
      expect(focused).toEqual(['src/lib/fixed.ts', 'src/lib/caller.ts']);
      write('.prospec/focus.json', JSON.stringify({
        changes: [{ path: focused[0], functions: ['parse'] }], bounded: true, contract_changed: false,
        predicate: 'returned strings with boundary whitespace', ripple,
      }));
      write('.prospec/round.json', JSON.stringify([{ ...finding, status: 'fixed' }]));
      const result = await reviewMerge({ cwd: root, change: 'x', round: 3,
        findingsPath: path.join(root, '.prospec/round.json'), focusPath: path.join(root, '.prospec/focus.json') });
      expect(result.reviewScope).toMatchObject({ mode: 'focused', in_loop: 3, files: 1 });
      expect(await certify()).toMatchObject({ recorded: true });
      expect((await record()).grade).toBe('A');
      expect(readFileSync(path.join(root, '.prospec/changes/x/verify.md'), 'utf8')).toContain('#3 focused (in_loop=3, local, files=1, companions=0)');
    });

    it('includes round modes and their basis in verify evidence without changing grade or duplicating a replay', async () => {
      await merge();
      await merge([], 2);
      await merge([{ ...major, status: 'fixed' }], 3);
      expect(await certify()).toMatchObject({ recorded: true });
      expect((await record()).grade).toBe('A');
      const evidence = () => readFileSync(path.join(root, '.prospec/changes/x/verify.md'), 'utf8');
      const first = evidence();
      expect((await record()).grade).toBe('A');
      expect(evidence()).toBe(first);
      expect(first.match(/#\d+ full \(in_loop=\d+, \w+\)/g)).toEqual([
        '#1 full (in_loop=1, required)', '#2 full (in_loop=2, required)', '#3 full (in_loop=3, default)',
      ]);
    });
  });

  it('records an empty first review as a clean table', async () => {
    expect(await merge([])).toMatchObject({ totalRows: 0, round: { roundNumber: 1, majors: 0 } });
    expect(parseReviewDocument(review()).rows).toEqual([]);
    expect(review()).toContain('<!-- prospec:review-clean -->');
    expect(counts(1)).toMatchObject({ result: 'PASS', majors: 0 });
  });

  it('carries a major through empty input, counts its fixed re-report and verifies only the reviewed inputs', async () => {
    await merge();
    expect(await merge([], 2)).toMatchObject({ totalRows: 1, round: { roundNumber: 2, majors: 0 } });
    expect(parseReviewDocument(review()).rows).toMatchObject([{ ...major, origin_round: 1 }]);
    expect(review()).not.toContain('<!-- prospec:review-clean -->');
    expect(counts(2)).toMatchObject({ result: 'WARN', majors: 0 });
    const before = readFileSync(metadataPath());
    await expect(check({ cwd: root, change: 'x', recordReview: true })).rejects.toThrow(/review merge/);
    expect(readFileSync(metadataPath())).toEqual(before);

    write('src/feature.ts', 'export const value = 1;\n');
    git('add', 'src/feature.ts');
    await check({ cwd: root, change: 'x', recordTests: true });
    const fixed = { ...major, status: 'fixed' };
    const minor: ReviewFinding = { id: 'F-2', location: 'src/feature.ts:1', severity: 'minor', lens: 'clarity', status: 'open', summary: 'rename value' };
    expect(await merge([fixed, minor], 3)).toMatchObject({ totalRows: 2, round: { roundNumber: 3, majors: 1 } });
    expect(parseReviewDocument(review()).rows).toMatchObject([{ ...fixed, origin_round: 1 }, { ...minor, origin_round: 3 }]);
    expect(counts(3)).toMatchObject({ result: 'PASS', majors: 1 });

    await expect(record()).rejects.toThrow(/review-provenance FAILs/);
    expect(await check({ cwd: root, change: 'x', recordReview: true })).toMatchObject({ recorded: true });
    expect((await record()).grade).toBe('A');
    write('src/feature.ts', 'export const value = 2;\n');
    await expect(record()).rejects.toThrow(/review-provenance FAILs/);
  });

  it('record-tests → implemented → review merge certifies from the recorded run without spawning the suite again', async () => {
    const runs = suiteRuns();
    backToTasks();
    const status = await changeStatus({ cwd: root, change: 'x', quiet: true, to: 'implemented' });
    expect(status).toMatchObject({ changed: true, testGate: { verdict: 'pass' } });
    const merged = await merge();
    expect(merged.testGate).toEqual({ verdict: 'pass', warningRecorded: false });
    expect(merged.totalRows).toBe(1);
    expect(suiteRuns()).toBe(runs);
    expect(readFileSync(path.join(root, '.prospec/changes/x/review.md'), 'utf8')).not.toContain('test_failures');
  });

  it('a code change stales the evidence for both entrances and leaves metadata byte-identical', async () => {
    backToTasks();
    write('src/feature.ts', 'export const later = true;\n');
    git('add', 'src/feature.ts');
    const before = readFileSync(metadataPath());
    await expect(changeStatus({ cwd: root, change: 'x', quiet: true, to: 'implemented' })).rejects.toThrow(/stale test run/);
    await expect(changeStatus({ cwd: root, change: 'x', quiet: true, to: 'implemented' })).rejects.toThrow(INDEX_INPUTS_HINT);
    await expect(merge()).rejects.toBeInstanceOf(TestGateError);
    expect(readFileSync(metadataPath())).toEqual(before);
    expect(readFileSync(metadataPath(), 'utf8')).toContain('status: tasks');
    // a stale attempt is not a NEW failure: no metrics-only review.md is created
    expect(readdirSync(path.join(root, '.prospec/changes/x'))).not.toContain('review.md');
  });

  it('an equivalent commit keeps the evidence fresh — no re-record, no suite run', async () => {
    const runs = suiteRuns();
    backToTasks();
    git('add', '.'); git('commit', '-qm', 'equivalent inputs');
    const status = await changeStatus({ cwd: root, change: 'x', quiet: true, to: 'implemented' });
    expect(status.testGate?.verdict).toBe('pass');
    expect(suiteRuns()).toBe(runs);
  });

  it('a sibling change with red evidence never touches the target verdict', async () => {
    write('.prospec/changes/y/metadata.yaml', 'name: y\ncreated_at: "2026-09-05"\nstatus: implemented\nscale: full\nrelated_modules: []\ntest_provenance:\n  command: node -e 1\n  exit_code: 1\n  digest: Z\n  date: "2026-09-05"\n');
    backToTasks();
    expect((await changeStatus({ cwd: root, change: 'x', quiet: true, to: 'implemented' })).testGate?.verdict).toBe('pass');
    expect((await merge()).testGate.verdict).toBe('pass');
  });

  it('the latest recorded failure outranks the older PASS, and review merge counts each distinct failed attempt once', async () => {
    write('suite.cjs', "const fs=require('fs');const p='.prospec/suite-count';fs.writeFileSync(p,String(Number(fs.existsSync(p)?fs.readFileSync(p,'utf8'):0)+1));process.exitCode=1;");
    git('add', '.'); git('commit', '-qm', 'break the suite');
    const first = await check({ cwd: root, change: 'x', recordTests: true });
    expect(first).toMatchObject({ kind: 'record-tests', recorded: true, exitCode: 1 });
    backToTasks();
    const refusal = await changeStatus({ cwd: root, change: 'x', quiet: true, to: 'implemented' }).catch((e: unknown) => e);
    expect(refusal).toBeInstanceOf(TestGateError);
    expect((refusal as TestGateError).reason).toMatch(/exited 1/);
    const runs = suiteRuns();
    await expect(merge()).rejects.toBeInstanceOf(TestGateError);
    expect(review()).toMatch(/^<!-- prospec:review-metrics test_failures="1" test_failure_ids="[^"]+" -->\n$/);
    // same attempt replayed: no increment; a second distinct failed attempt: two
    await expect(merge()).rejects.toBeInstanceOf(TestGateError);
    expect(review()).toContain('test_failures="1"');
    await check({ cwd: root, change: 'x', recordTests: true });
    await expect(merge()).rejects.toBeInstanceOf(TestGateError);
    expect(review()).toContain('test_failures="2"');
    // the gates themselves never ran the suite — only the two record-tests did
    expect(suiteRuns()).toBe(runs + 1);
    // a green run supersedes the failure and clears the streak
    write('suite.cjs', "const fs=require('fs');const p='.prospec/suite-count';fs.writeFileSync(p,String(Number(fs.existsSync(p)?fs.readFileSync(p,'utf8'):0)+1));");
    git('add', '.'); git('commit', '-qm', 'fix the suite');
    await check({ cwd: root, change: 'x', recordTests: true });
    const merged = await merge();
    expect(merged.testGate.verdict).toBe('pass');
    expect(review()).not.toContain('test_failures');
  });
});
