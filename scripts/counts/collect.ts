import type { TestModule } from 'vitest/node';
import { deriveTestCounts, type VitestFileResult } from './derive.js';
import { expectedTestFiles, stampFor, testFileMismatch, workTreeDigest } from './report-source.js';

function collectedFile(module: TestModule): VitestFileResult {
  const name = module.moduleId;
  for (const suite of [module, ...module.children.allSuites()]) {
    const [error] = suite.errors();
    if (error) throw new Error(`${name}: ${error.message ?? error.name}`);
    const state = suite.state();
    if (state === 'failed' || state === 'queued') throw new Error(`${name}: collection ${state}`);
  }
  const tests = [...module.children.allTests()];
  if (!tests.length) throw new Error(`${name}: no tests collected`);
  for (const test of tests) {
    if (test.result().state === 'failed') throw new Error(`${name}: failed to collect ${test.name}`);
  }
  return { name, assertionResults: tests };
}

function rejectUnhandled(errors: readonly unknown[]): void {
  if (!errors.length) return;
  const error = errors[0];
  const reason = error && typeof error === 'object' && 'message' in error ? error.message : error;
  throw new Error(`unhandled collection error: ${String(reason)}`);
}

export async function collectTestCounts(root: string): Promise<Record<string, number>> {
  const before = workTreeDigest(root);
  if ('reason' in before) throw new Error(`work-tree digest unavailable before collection: ${before.reason}`);
  const { createVitest } = await import('vitest/node');
  const ctx = await createVitest('test', { root, watch: false });
  let testResults: VitestFileResult[];
  try {
    const { testModules, unhandledErrors } = await ctx.collect();
    rejectUnhandled(unhandledErrors);
    testResults = testModules.map(collectedFile);
  } finally {
    await ctx.close();
  }
  // Workers can report rejections after collect() snapshots its errors.
  rejectUnhandled(ctx.state.getUnhandledErrors());

  const stamp = stampFor({ before, after: workTreeDigest(root), reason: undefined });
  if ('unusable' in stamp) throw new Error(stamp.unusable);
  const expected = expectedTestFiles(root);
  const mismatch = testFileMismatch(testResults.map((file) => file.name), expected, root, 'collection');
  if (mismatch) throw new Error(mismatch);
  if (testResults.length !== expected.length) throw new Error('duplicate test files in collection');
  const counts = deriveTestCounts({ testResults });
  if (!counts) throw new Error('no tests collected');
  return counts;
}
