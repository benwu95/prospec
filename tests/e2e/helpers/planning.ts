import * as fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import type { ChangeStatus } from '../../../src/types/change.js';
import type { ChangeRoute, StatusReport } from '../../../src/types/status.js';
import { PLAN_VERIFIER_DIMENSIONS, TASKS_VERIFIER_DIMENSIONS, type PlanningVerdict } from '../../../src/types/station.js';
import { readChangeMetadata } from '../../../src/lib/change-metadata.js';
import { withVerifiedPremise } from '../../helpers/premise.js';
import { runCliInProcess } from './run-cli.js';

export async function checkTransition(
  cwd: string,
  dir: string,
  route: Pick<ChangeRoute, 'status' | 'scale' | 'code' | 'next'> & { gate: string },
  args: string[],
  write: { exit: 0; status: ChangeStatus } | { exit: 1; remedy: string },
) {
  const file = path.join(dir, 'metadata.yaml');
  const before = fs.readFileSync(file);
  const status = await runCliInProcess(['status', '--json'], { cwd });
  expect(status.exitCode, status.stderr).toBe(0);
  const report: StatusReport = JSON.parse(status.stdout);
  const actual = report.changes.find(change => change.name === path.basename(dir));
  const { gate, ...expected } = route;
  expect(actual).toMatchObject(expected);
  expect(actual?.blockingGates.join(' ')).toContain(gate);
  expect(fs.readFileSync(file)).toEqual(before);

  const result = await runCliInProcess(args, { cwd });
  expect(result.exitCode, result.stderr).toBe(write.exit);
  if (write.exit === 1) {
    expect(result.stderr).toContain(write.remedy);
    expect(fs.readFileSync(file)).toEqual(before);
  } else {
    expect(readChangeMetadata(file, path.basename(dir)).metadata.status).toBe(write.status);
  }
  return result;
}

async function requireSuccess(cwd: string, args: string[]): Promise<void> {
  const result = await runCliInProcess(args, { cwd });
  if (result.exitCode !== 0) throw new Error(`${args.join(' ')}: ${result.stderr}\n${result.stdout}`);
}

export async function passVerifier(cwd: string, station: 'plan' | 'tasks'): Promise<void> {
  await recordVerifier(cwd, station, 'PASS', 'Fixture report');
}

export async function recordVerifier(
  cwd: string, station: 'plan' | 'tasks', verdict: PlanningVerdict, evidence: string,
): Promise<void> {
  const file = path.join(cwd, '.prospec', `setup-${station}.json`);
  const names = station === 'plan' ? PLAN_VERIFIER_DIMENSIONS : TASKS_VERIFIER_DIMENSIONS;
  fs.writeFileSync(file, JSON.stringify({
    verdict,
    dimensions: Object.fromEntries(names.map(name => [name, { result: verdict, rationale: 'Fixture audit' }])),
    evidence,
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

const candidate = (id: string, chain: string[]) => ({
  id, title: id, overview: 'o', trade_offs: { pros: [], cons: [], blast_radius: 'b' }, call_chain: chain,
});
const decision = {
  recommended_option: 'option-a',
  evaluation_matrix: [
    { dimension: 'blast_radius_complexity', winner: 'option-a', score_rationale: 'x' },
    { dimension: 'constitution_layering', winner: 'tie', score_rationale: 'x' },
    { dimension: 'extensibility_simplicity', winner: 'option-a', score_rationale: 'x' },
  ],
  rationale: 'in-session comparison',
  graded_by: 'in-session',
};
export async function initPlan(cwd: string, scale: 'standard' | 'full'): Promise<string> {
  await requireSuccess(cwd, ['init', '--name', 'e2e', '--agents', 'claude']);
  await requireSuccess(cwd, ['change', 'story', 'pick-arch', '--no-related-modules', '--description', 'fixture']);
  const dir = path.join(cwd, '.prospec/changes/pick-arch');
  await fs.promises.writeFile(
    path.join(dir, 'proposal.md'),
    withVerifiedPremise('# Proposal: pick-arch\n\n## User Story\n\n### US-1: Title [P1]\n\n**Acceptance Scenarios:**\n- WHEN action THEN result\n'),
  );
  await requireSuccess(cwd, ['change', 'story', 'pick-arch', '--freeze-scenarios']);
  await requireSuccess(cwd, ['change', 'scale', scale]);
  await requireSuccess(cwd, ['change', 'plan']);
  // Phase 4 writes the candidates and decision before Phase 6 records the verifier,
  // which stamps the recommendation it audited.
  if (scale === 'full') {
    fs.mkdirSync(path.join(dir, 'candidates'));
    fs.writeFileSync(path.join(dir, 'candidates/option-a.json'), JSON.stringify(candidate('option-a', ['src/lib/a.ts → src/types/a.ts'])));
    fs.writeFileSync(path.join(dir, 'candidates/option-b.json'), JSON.stringify(candidate('option-b', ['src/types/a.ts → src/lib/a.ts'])));
    fs.writeFileSync(path.join(dir, 'candidates/decision.json'), JSON.stringify(decision));
  }
  return dir;
}
