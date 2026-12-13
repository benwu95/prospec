import * as fs from 'node:fs';
import path from 'node:path';
import { PLAN_VERIFIER_DIMENSIONS, TASKS_VERIFIER_DIMENSIONS } from '../../../src/types/station.js';
import { runCliInProcess } from './run-cli.js';

async function requireSuccess(cwd: string, args: string[]): Promise<void> {
  const result = await runCliInProcess(args, { cwd });
  if (result.exitCode !== 0) throw new Error(`${args.join(' ')}: ${result.stderr}\n${result.stdout}`);
}

export async function passVerifier(cwd: string, station: 'plan' | 'tasks'): Promise<void> {
  const file = path.join(cwd, '.prospec', `setup-${station}.json`);
  const names = station === 'plan' ? PLAN_VERIFIER_DIMENSIONS : TASKS_VERIFIER_DIMENSIONS;
  fs.writeFileSync(file, JSON.stringify({
    verdict: 'PASS',
    dimensions: Object.fromEntries(names.map(name => [name, { result: 'PASS', rationale: 'Fixture audit' }])),
    evidence: 'Fixture report',
  }));
  await requireSuccess(cwd, ['change', 'log', '--skill', `prospec-${station}`, '--verifier-report', file]);
}

export async function freezeScenarios(cwd: string, name: string): Promise<void> {
  fs.appendFileSync(path.join(cwd, '.prospec/changes', name, 'proposal.md'),
    '\n## User Stories\n\n### US-1: Example [P1]\n\n**Acceptance Scenarios:**\n- WHEN action THEN result\n');
  await requireSuccess(cwd, ['change', 'story', name, '--freeze-scenarios']);
}

export async function enterQuickTasks(cwd: string, name: string): Promise<void> {
  await requireSuccess(cwd, ['change', 'scale', 'quick']);
  await freezeScenarios(cwd, name);
  await requireSuccess(cwd, ['change', 'tasks']);
  await passVerifier(cwd, 'tasks');
}
