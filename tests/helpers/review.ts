import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { execute as check } from '../../src/services/check.service.js';
import { execute as reviewMerge } from '../../src/services/review-merge.service.js';

export function mergeCleanReview(cwd: string, change: string) {
  const findingsPath = path.join(cwd, '.prospec/changes', change, 'findings.json');
  writeFileSync(findingsPath, '[]');
  return reviewMerge({ cwd, change, findingsPath, quiet: true });
}

export async function recordCleanReview(cwd: string, change: string) {
  await mergeCleanReview(cwd, change);
  const result = await check({ cwd, change, recordReview: true });
  if (result.kind !== 'record-review' || !result.recorded) throw new Error('Missing fixture review baseline');
}
