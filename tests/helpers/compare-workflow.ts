import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { classify } from './workflow-outcome.js';
import { readReport } from '../../scripts/counts/report-source.js';

const vitest = fileURLToPath(new URL('vitest.mjs', import.meta.resolve('vitest/package.json')));
const service = 'tests/unit/services/verify-record.service.test.ts';
const groups = {
  existing: ['tests/unit/lib/verify-grade.test.ts', 'tests/unit/lib/status-router-rules.test.ts',
    service, '-t', '^(?!.*workflow commands)'],
  generated: [service, '-t', 'workflow commands executes every operation'],
};
const report = z.object({
  success: z.boolean(),
  testResults: z.array(z.object({
    name: z.string(),
    message: z.literal(''),
    assertionResults: z.array(z.object({
      fullName: z.string(),
      status: z.enum(['passed', 'failed', 'skipped']),
      failureMessages: z.array(z.string()),
    })),
  })),
});
const timeout = Number(process.env.WORKFLOW_TIMEOUT_MS ?? 60_000);
if (!Number.isSafeInteger(timeout) || timeout < 1) throw new Error('Invalid WORKFLOW_TIMEOUT_MS');

function run(group: keyof typeof groups, mutation: string, baseline?: string[]) {
  const temp = mkdtempSync(join(tmpdir(), 'prospec-mutant-'));
  try {
    const file = join(temp, 'result.json');
    const start = performance.now();
    const child = spawnSync(process.execPath, [vitest, 'run', '--config', 'tests/helpers/workflow-mutants.config.ts',
      '--reporter=json', '--outputFile=' + file, ...groups[group]], {
      encoding: 'utf8', timeout, killSignal: 'SIGKILL',
      env: { ...process.env, WORKFLOW_MUTANT: mutation },
    });
    const ms = Math.round(performance.now() - start);
    if (child.error && 'code' in child.error && child.error.code === 'ETIMEDOUT') {
      console.info(JSON.stringify({ group, mutation, ms, result: 'timeout' }));
      process.exitCode = 1;
      return;
    }
    if (child.error) throw child.error;
    if (baseline && !child.stderr.includes('Applied workflow mutant ' + mutation)) {
      throw new Error('Missing mutation receipt: ' + child.stderr);
    }
    const read = readReport(process.cwd(), file);
    if ('reason' in read) throw new Error(read.reason + child.stderr);
    const { success, testResults } = report.parse(read.report);
    const cases = testResults.flatMap(suite => suite.assertionResults.filter(t => t.status !== 'skipped')
      .map(t => ({ ...t, id: suite.name + ' > ' + t.fullName })));
    const ids = cases.map(t => t.id).sort();
    const failures = cases.filter(t => t.status === 'failed');
    const required = groups[group].filter(arg => arg.endsWith('.test.ts'));
    if (required.some(path => !cases.some(t => t.id.replaceAll('\\', '/').includes(path)))
      || (baseline && JSON.stringify(ids) !== JSON.stringify(baseline))
      || child.status !== (success ? 0 : 1) || success !== (failures.length === 0)) {
      throw new Error('Incomplete comparison: ' + child.stderr);
    }
    const result = classify(group, mutation, failures);
    console.info(JSON.stringify({ group, mutation, ms, result, ran: ids.length,
      failed: failures.map(t => t.fullName), witness: failures[0]?.failureMessages[0]?.split('\n    at')[0] }));
    if (result === 'timeout' || result === 'invalid') process.exitCode = 1;
    return success ? ids : undefined;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

for (const key of ['WORKFLOW_PATH', 'WORKFLOW_SEED', 'WORKFLOW_REPLAY', 'WORKFLOW_INJECT']) delete process.env[key];
const existing = run('existing', 'original');
const generated = run('generated', 'original');
if (existing && generated) {
  for (const mutation of ['grading', 'routing', 'consumption']) {
    run('existing', mutation, existing);
    run('generated', mutation, generated);
  }
}
