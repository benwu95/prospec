import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { collectTestCounts } from '../../../scripts/counts/collect.js';
import { expectedTestFiles, workTreeDigest } from '../../../scripts/counts/report-source.js';

const { createVitest, collect, close } = vi.hoisted(() => ({
  createVitest: vi.fn(), collect: vi.fn(), close: vi.fn(),
}));
vi.mock('vitest/node', () => ({ createVitest }));
vi.mock('../../../scripts/counts/report-source.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../scripts/counts/report-source.js')>(),
  expectedTestFiles: vi.fn(), workTreeDigest: vi.fn(),
}));

const root = process.cwd();
const file = 'tests/unit/a.test.ts';

function moduleFor(name = file, states = ['pending']) {
  return {
    moduleId: path.join(root, name),
    errors: () => [],
    state: (): string => 'pending',
    children: {
      allSuites: () => [],
      allTests: () => states.map((state) => ({ result: () => ({ state }) })),
    },
  };
}

describe('collectTestCounts', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(workTreeDigest).mockReturnValue({ digest: 'same' });
    vi.mocked(expectedTestFiles).mockReturnValue([file]);
    createVitest.mockResolvedValue({ collect, close, state: { getUnhandledErrors: () => [] } });
    collect.mockResolvedValue({ testModules: [moduleFor()], unhandledErrors: [] });
  });

  it('counts skipped and expanded cases through the report buckets and closes before the final digest', async () => {
    const paths = [file, 'tests/contract/b.test.ts', 'tests/integration/c.test.ts', 'tests/e2e/d.test.ts'];
    vi.mocked(expectedTestFiles).mockReturnValue(paths);
    const testModules = paths.map((p) => moduleFor(p));
    testModules[0] = moduleFor(file, ['pending', 'pending', 'skipped']);
    collect.mockResolvedValue({ testModules, unhandledErrors: [] });
    expect(await collectTestCounts(root)).toEqual({
      'tests.files': 4, 'tests.total': 6, 'tests.unit': 3, 'tests.contract': 1, 'tests.integration': 1, 'tests.e2e': 1,
    });
    expect(createVitest).toHaveBeenCalledWith('test', expect.objectContaining({ root, watch: false }));
    expect(collect).toHaveBeenCalledWith();
    expect(close).toHaveBeenCalledOnce();
    expect(workTreeDigest).toHaveBeenCalledTimes(2);
    expect(close.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(workTreeDigest).mock.invocationCallOrder[1]!);
  });

  it.each([
    ['unhandled', [moduleFor()], [new Error('worker failed')], /worker failed/],
    ['unknown rejection', [moduleFor()], [undefined], /unhandled/i],
    ['serialized rejection', [moduleFor()], [{ message: 'worker crashed' }], /worker crashed/],
    ['queued module', [{ ...moduleFor(), state: (): string => 'queued' }], [], /queued/],
    ['failed module', [{ ...moduleFor(), state: (): string => 'failed' }], [], /failed/],
    ['module', [{ ...moduleFor(), errors: () => [new Error('import failed')] }], [], /import failed/],
    ['suite', [{ ...moduleFor(), children: { ...moduleFor().children, allSuites: () => [
      { errors: () => [new Error('nested suite failed')] },
    ] } }], [], /nested suite failed/],
    ['case', [moduleFor(file, ['failed'])], [], /failed/i],
    ['empty module', [moduleFor(file, [])], [], /no tests/i],
    ['empty collection', [], [], /missing|empty|no test/i],
    ['duplicate', [moduleFor(), moduleFor()], [], /duplicate/i],
    ['extra', [moduleFor(), moduleFor('tests/extra.test.ts')], [], /unexpected/],
    ['missing', [moduleFor('tests/other.test.ts')], [], /missing/],
    ['unreadable', [{}], [], /./],
  ] as const)('rejects %s and closes the context', async (_, testModules, unhandledErrors, reason) => {
    collect.mockResolvedValue({ testModules, unhandledErrors });
    await expect(collectTestCounts(root)).rejects.toThrow(reason);
    expect(close).toHaveBeenCalledOnce();
  });

  it('rejects errors reported by workers during shutdown', async () => {
    const errors: Error[] = [];
    createVitest.mockResolvedValue({ collect, close, state: { getUnhandledErrors: () => errors } });
    close.mockImplementation(async () => { errors.push(new Error('late worker error')); });
    await expect(collectTestCounts(root)).rejects.toThrow('late worker error');
  });

  it.each([createVitest, collect, close])('propagates a rejected lifecycle call %#', async (call) => {
    call.mockRejectedValue(new Error('lifecycle failure'));
    await expect(collectTestCounts(root)).rejects.toThrow('lifecycle failure');
    expect(close).toHaveBeenCalledTimes(call === createVitest ? 0 : 1);
  });

  it.each([
    [{ reason: 'before failed' }, { digest: 'ok' }, /before failed/],
    [{ digest: 'ok' }, { reason: 'after failed' }, /after failed/],
    [{ digest: 'ok' }, { digest: 'other' }, /files changed/],
  ] as const)('requires stable digests %#', async (before, after, reason) => {
    vi.mocked(workTreeDigest).mockReturnValueOnce(before).mockReturnValueOnce(after);
    await expect(collectTestCounts(root)).rejects.toThrow(reason);
  });
});
