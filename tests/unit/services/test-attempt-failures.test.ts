import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { promises as fileSystem, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { mergeCleanReview } from '../../helpers/review.js';
import { gitIn } from '../../helpers/git-fixture.js';
import { execute } from '../../../src/services/check.service.js';
import { DEFAULT_TEST_TIMEOUT_MS, runTestCommand } from '../../../src/lib/test-runner.js';
import { readChangeMetadata, writeChangeMetadataDoc } from '../../../src/lib/change-metadata.js';
import { computeChangeState, computeTestState } from '../../../src/lib/drift-sources.js';
vi.mock('../../../src/lib/test-runner.js', async (original) => {
  const actual = await original<typeof import('../../../src/lib/test-runner.js')>();
  return { ...actual, runTestCommand: vi.fn(actual.runTestCommand) };
});
vi.mock('../../../src/lib/change-metadata.js', async (original) => {
  const actual = await original<typeof import('../../../src/lib/change-metadata.js')>();
  return { ...actual, writeChangeMetadataDoc: vi.fn(actual.writeChangeMetadataDoc) };
});
vi.mock('../../../src/lib/drift-sources.js', async (original) => {
  const actual = await original<typeof import('../../../src/lib/drift-sources.js')>();
  return { ...actual, computeTestState: vi.fn(actual.computeTestState) };
});
vi.setConfig({ testTimeout: 90_000 });
let root: string;
const meta = () => readChangeMetadata(path.join(root, '.prospec/changes/x/metadata.yaml'), 'x').metadata;
const run = () => execute({ cwd: root, change: 'x', recordTests: true });
const status = async () => { const r = await execute({ cwd: root }); if (r.kind !== 'report') throw Error('report'); return r.report.structural.checks.find(c => c.id === 'test-provenance')?.status; };
const outcome = (exit_code: number | null, extra = {}) => ({ command: `${process.execPath} -e process.exit(0)`, exit_code, timed_out: false, timeout_ms: 10, ...extra });
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'attempt-failure-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  mkdirSync(path.join(root, '.prospec/changes/x'), { recursive: true });
  writeFileSync(path.join(root, '.prospec/changes/x/metadata.yaml'), 'name: x\ncreated_at: today\nstatus: implemented\nscale: full\n');
  writeFileSync(path.join(root, '.prospec.yaml'), `version: "1.0"\nproject:\n  name: t\ntech_stack:\n  test_command: ${process.execPath} -e process.exit(0)\n`);
});
afterEach(() => { vi.clearAllMocks(); rmSync(root, { recursive: true, force: true }); });
it.each(['timeout', 'crash', 'unavailable'])('keeps a real failure through a later %s and clears only on stable success', async (kind) => {
  await run(); expect(await status()).toBe('pass');
  vi.mocked(runTestCommand).mockResolvedValueOnce(outcome(1)); await run();
  vi.mocked(runTestCommand).mockResolvedValueOnce(outcome(null, kind === 'timeout' ? { timed_out: true } : kind === 'crash' ? { signal: 'SIGSEGV' } : { error: 'unavailable' }));
  await run(); expect(await status()).toBe('fail'); expect(meta().test_provenance?.exit_code).toBe(1);
  expect(meta().test_attempt?.outcome).toBe(kind === 'crash' ? 'unprovable' : kind);
  await run(); expect(await status()).toBe('pass');
});
it.each([
  ['a signal that interrupted the runner', { interrupted_by: 'SIGTERM' }, 'test run interrupted by SIGTERM', 'SIGTERM'],
  ['a turn lost before the suite started', { command: '', queue_abort: 'not-started' as const }, 'lost before the suite started', undefined],
  ['a turn lost while the suite ran', { queue_abort: 'lost' as const, hook_error: 'the test queue turn was lost' }, 'the suite was killed', undefined],
])('finalizes a non-passing attempt for %s and certifies nothing (REQ-SERVICES-068)', async (_label, extra, reason, interruptedBy) => {
  await run(); expect(await status()).toBe('pass');
  vi.mocked(runTestCommand).mockResolvedValueOnce(outcome(null, extra));
  const result = await run();
  expect(result).toMatchObject({ kind: 'record-tests', recorded: false });
  expect(result.kind === 'record-tests' && result.interruptedBy).toBe(interruptedBy);
  expect(meta().test_attempt).toMatchObject({ outcome: 'unprovable', command: `${process.execPath} -e process.exit(0)` });
  expect(meta().test_attempt?.reason).toContain(reason);
  expect(meta().test_attempt?.exit_code).toBeUndefined();
  expect(await status()).toBe('fail');
});
it('keeps a spawn error reason without the index-input hint even though inputs moved', async () => {
  writeFileSync(path.join(root, 'noise.log'), 'before');
  execFileSync('git', ['add', 'noise.log'], { cwd: root, stdio: 'pipe' });
  vi.mocked(runTestCommand).mockImplementationOnce(async () => {
    writeFileSync(path.join(root, 'noise.log'), 'x');
    return outcome(null, { error: 'spawn ENOENT' });
  });
  await run();
  expect(meta().test_attempt).toMatchObject({ outcome: 'unavailable', reason: 'spawn ENOENT' });
});
it('leaves running and invalidates older PASS when the runner throws', async () => {
  await run();
  vi.mocked(runTestCommand).mockImplementationOnce(async () => { throw Error('runner crashed'); });
  await expect(run()).rejects.toThrow('runner crashed');
  expect(meta().test_attempt?.outcome).toBe('running'); expect(await status()).toBe('fail');
});
it('keeps running when final write fails, so older PASS never certifies it', async () => {
  await run();
  vi.mocked(runTestCommand).mockImplementationOnce(async () => {
    vi.mocked(writeChangeMetadataDoc).mockRejectedValueOnce(Error('write failed'));
    return outcome(0);
  });
  expect(await run()).toMatchObject({ recorded: false });
  expect(meta().test_attempt?.outcome).toBe('running'); expect(await status()).toBe('fail');
});
it('rechecks the scoped capture under the metadata claim before publishing success', async () => {
  await fileSystem.appendFile(path.join(root, '.prospec.yaml'), 'test_evidence:\n  scope: change\n  base: refs/heads/stable\n  dependencies: [tracked]\n');
  await fileSystem.appendFile(path.join(root, '.prospec/changes/x/metadata.yaml'), 'related_modules: []\n');
  const file = path.join(root, 'tracked');
  writeFileSync(file, 'original');
  gitIn(root, 'add', '.');
  gitIn(root, 'commit', '-qm', 'base');
  gitIn(root, 'branch', 'stable');
  const { writeChangeMetadataDoc: publish } = await vi.importActual<typeof import('../../../src/lib/change-metadata.js')>('../../../src/lib/change-metadata.js');
  vi.mocked(writeChangeMetadataDoc).mockImplementationOnce(publish).mockImplementationOnce(async (...args) => {
    writeFileSync(file, 'mutated between after-capture and publication');
    await publish(...args);
  });
  const moved = {
    details: { metadata_published: false },
    message: expect.stringContaining('git status --porcelain --untracked-files=all'),
  };
  await expect.soft(run()).rejects.toMatchObject(moved);
  expect(meta().test_attempt?.outcome).toBe('running');
  expect(meta().test_provenance).toBeUndefined();

  await run();
  await mergeCleanReview(root, 'x');
  vi.mocked(writeChangeMetadataDoc).mockImplementationOnce(async (...args) => {
    writeFileSync(file, 'mutated while recording review');
    await publish(...args);
  });
  await expect.soft(execute({ cwd: root, change: 'x', recordReview: true })).rejects.toMatchObject(moved);
  expect(meta().review_provenance).toBeUndefined();

  vi.mocked(writeChangeMetadataDoc).mockImplementationOnce(publish).mockImplementationOnce(async (...args) => {
    await fileSystem.unlink(file);
    await publish(...args);
  });
  await expect(run()).rejects.toMatchObject({
    details: { metadata_published: false },
    message: expect.stringContaining('Missing dependency file: tracked'),
  });
  expect(meta().test_attempt?.outcome).toBe('running');
});

it('persists actual nonzero exit even when after-capture fails', async () => {
  vi.mocked(runTestCommand).mockImplementationOnce(async () => {
    vi.mocked(computeTestState).mockReturnValueOnce({ digest: null, clean: null, reason: 'unreadable', identity: { fingerprintVersion: 'snapshot-v2', scope: 'repository-inputs-v2' } });
    return outcome(7);
  });
  expect(await run()).toMatchObject({ recorded: true, exitCode: 7 });
  expect(meta().test_provenance?.exit_code).toBe(7); expect(meta().test_attempt?.outcome).toBe('failed');
  expect(meta().test_attempt?.after_digest).toBeUndefined();
  expect(await status()).toBe('fail');
});
it('migrates a legacy record only through a real successful invocation', async () => {
  const { doc } = readChangeMetadata(path.join(root, '.prospec/changes/x/metadata.yaml'), 'x');
  doc.set('test_provenance', { digest: computeChangeState(root).digest, command: 'legacy', exit_code: 0, date: 'today' });
  await writeChangeMetadataDoc(path.join(root, '.prospec/changes/x/metadata.yaml'), doc, 'x');
  expect(await status()).toBe('fail'); await run();
  expect(runTestCommand).toHaveBeenCalledTimes(1); expect(await status()).toBe('pass');
  expect(meta().test_provenance?.fingerprint_version).toBe('test-inputs-v1');
});

it('records running and passing attempts without breaking metadata aliases (F-265-7)', async () => {
  const metadataPath = path.join(root, '.prospec/changes/x/metadata.yaml');
  writeFileSync(metadataPath, 'name: x\ncreated_at: today\nstatus: implemented\nscale: full\n# reusable module list\ncustom_modules: &modules [ lib ]\nrelated_modules: *modules\n');
  expect(await run()).toMatchObject({ recorded: true, exitCode: 0 });
  expect(meta().related_modules).toEqual(['lib']);
  expect(meta().custom_modules).toEqual(['lib']);
  expect(meta().test_attempt?.outcome).toBe('passed');
  expect(await status()).toBe('pass');
});

it.each(['none', 'passed', 'failed'])('keeps actual unavailable diagnostics after %s evidence (V-265-1)', async (prior) => {
  const configPath = path.join(root, '.prospec.yaml');
  if (prior === 'failed') writeFileSync(configPath, `version: "1.0"\nproject:\n  name: t\ntech_stack:\n  test_command: ${process.execPath} -e process.exit(1)\n`);
  if (prior !== 'none') await run();
  writeFileSync(configPath, 'version: "1.0"\nproject:\n  name: t\ntech_stack:\n  test_command: definitely-missing-prospec-265-executable\n');
  expect(await run()).toMatchObject({ recorded: false, exitCode: null });
  expect(meta().test_attempt).toMatchObject({ outcome: 'unavailable', reason: expect.stringContaining('ENOENT') });
  expect(meta().test_attempt?.exit_code).toBeUndefined();
  const result = await execute({ cwd: root });
  if (result.kind !== 'report') throw Error('report');
  const check = result.report.structural.checks.find(c => c.id === 'test-provenance');
  if (prior === 'failed') {
    expect(check?.status).toBe('fail');
    expect(meta().test_provenance?.exit_code).toBe(1);
  } else {
    expect(check).toMatchObject({ status: 'skipped', reason: expect.stringContaining('ENOENT') });
    expect(check?.reason).toContain('definitely-missing-prospec-265-executable');
  }
});

it('does not certify an old command against a newly resolved config snapshot (F-265-4)', async () => {
  const configPath = path.join(root, '.prospec.yaml');
  const original = fileSystem.readFile;
  let reads = 0;
  const spy = vi.spyOn(fileSystem, 'readFile').mockImplementation(async (file, options) => {
    const bytes = await original(file, options);
    if (String(file) === configPath && ++reads === 2) {
      writeFileSync(configPath, String(bytes).replace('process.exit(0)', 'process.exit(1)'));
    }
    return bytes;
  });
  try {
    expect(await run()).toMatchObject({ recorded: false });
    expect(reads).toBe(2);
    expect(await status()).toBe('fail');
    expect(meta().test_attempt?.outcome).toBe('unprovable');
  } finally { spy.mockRestore(); }
});

describe('tech_stack.test_timeout_ms (REQ-TYPES-116)', () => {
  const writeConfig = (techStack: string) =>
    writeFileSync(path.join(root, '.prospec.yaml'), `version: "1.0"\nproject:\n  name: t\ntech_stack:\n${techStack}`);
  const command = `${process.execPath} -e process.exit(0)`;

  it('runs the suite under the configured cap', async () => {
    writeConfig(`  test_command: ${command}\n  test_timeout_ms: 4321\n`);
    await run();
    // The queue session hands the runner its spawn hook and the child environment.
    expect(runTestCommand).toHaveBeenCalledWith(root, command, 4321, undefined, expect.objectContaining({ onSpawn: expect.any(Function), env: expect.any(Object) }));
    expect(meta().test_attempt?.outcome).toBe('passed');
  });

  it('runs the suite under the shipped default when the key is absent', async () => {
    await run();
    expect(runTestCommand).toHaveBeenCalledWith(root, command, DEFAULT_TEST_TIMEOUT_MS, undefined, expect.objectContaining({ onSpawn: expect.any(Function), env: expect.any(Object) }));
  });

  it('records an unprovable attempt naming the key and its remedy without running an invalid cap', async () => {
    writeConfig(`  test_command: ${command}\n  test_timeout_ms: soon\n`);
    expect(await run()).toMatchObject({ recorded: false });
    expect(runTestCommand).not.toHaveBeenCalled();
    expect(meta().test_attempt).toMatchObject({
      outcome: 'unprovable',
      reason: expect.stringContaining('tech_stack.test_timeout_ms'),
    });
    expect(meta().test_attempt?.reason).toContain('omit the key');
    expect(meta().test_attempt?.reason).not.toContain('unreadable');
  });

  it('keeps a missing test command unavailable whatever the cap holds', async () => {
    writeConfig('  test_timeout_ms: soon\n');
    await run();
    expect(runTestCommand).not.toHaveBeenCalled();
    expect(meta().test_attempt?.outcome).toBe('unavailable');
  });

  it('kills a real run at the configured cap and names the setting in the reason', async () => {
    writeConfig(`  test_command: ${process.execPath} -e setTimeout(()=>{},10000)\n  test_timeout_ms: 300\n`);
    expect(await run()).toMatchObject({ recorded: false });
    expect(meta().test_attempt).toMatchObject({ outcome: 'timeout' });
    expect(meta().test_attempt?.reason).toContain('300 ms');
    expect(meta().test_attempt?.reason).toContain('tech_stack.test_timeout_ms');
  });
});
