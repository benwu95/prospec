import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, vi } from 'vitest';
import { readChangeMetadata, writeChangeMetadataDoc } from '../../../src/lib/change-metadata.js';
import { readConfig, resolvePauseAt } from '../../../src/lib/config.js';
import { isAiProposedPremise } from '../../../src/lib/premise.js';
import type { ChangeStatus } from '../../../src/types/change.js';
import type { StatusReport } from '../../../src/types/status.js';
import { gitIn } from '../../helpers/git-fixture.js';
import { premiseProposal, verifiedPremise } from '../../helpers/premise.js';
import { recordCliEvidence, configureEvidenceInputs } from './evidence.js';
import { runCliInProcess } from './run-cli.js';

const name = 'sample';
export const verify = ['verify', 'record', '--dimension', 'delta-spec-compliance=PASS',
  '--dimension', 'constitution=PASS', '--dimension', 'design=not-applicable', '--graded-by', 'fresh-subagent'];

export interface Setup {
  status: ChangeStatus;
  early?: boolean;
  pending?: 'prospec-tasks' | 'prospec-verify';
  backfill?: boolean;
  removePlan?: boolean;
}

async function requireSuccess(cwd: string, args: string[]) {
  const result = await runCliInProcess(args, { cwd });
  expect(result.exitCode, [args.join(' '), result.stderr, result.stdout].join('\n')).toBe(0);
  return result.stdout;
}

// Seed the starting station independently of each writer under investigation.
async function prepare(cwd: string, setup: Setup) {
  gitIn(cwd, 'init', '-q');
  await requireSuccess(cwd, ['init', '--name', name, '--agents', 'claude']);
  await requireSuccess(cwd, ['change', 'story', name, '--no-related-modules', '--description', 'fixture']);
  const dir = path.join(cwd, '.prospec/changes', name);
  const proposal = premiseProposal({ ...verifiedPremise, source: 'user-observation' });
  fs.writeFileSync(path.join(dir, 'proposal.md'), proposal +
    '\n## User Stories\n\n### US-1: Title [P1]\n\n**Acceptance Scenarios:**\n- WHEN action THEN result\n');
  await requireSuccess(cwd, ['change', 'scale', setup.backfill ? 'backfill' : 'standard']);
  await requireSuccess(cwd, ['change', 'story', name, '--freeze-scenarios']);
  const file = path.join(dir, 'metadata.yaml');
  const { doc } = readChangeMetadata(file, name);
  doc.set('status', setup.status === 'verified' ? 'implemented' : setup.status);
  await writeChangeMetadataDoc(file, doc, name);
  if (setup.status !== 'story') {
    fs.writeFileSync(path.join(dir, 'plan.md'), '# Plan\n');
    fs.writeFileSync(path.join(dir, 'delta-spec.md'), '# Delta Spec\n\n## ADDED\n\n## MODIFIED\n\n## REMOVED\n');
  }
  if (setup.removePlan) {
    fs.unlinkSync(path.join(dir, 'plan.md'));
    fs.unlinkSync(path.join(dir, 'delta-spec.md'));
  }
  if (setup.status === 'tasks' || setup.status === 'implemented') {
    fs.writeFileSync(path.join(dir, 'tasks.md'), '- [x] T1 Fixture complete\n');
  }
  if (setup.status === 'verified') {
    await recordCliEvidence(cwd, name);
    expect(fs.statSync(path.join(dir, 'review.md')).size).toBeGreaterThan(0);
    expect(state(dir).review).toBe(true);
    await requireSuccess(cwd, verify);
    await requireSuccess(cwd, ['archive', name, '--dry-run']);
  } else {
    if (setup.early) configureEvidenceInputs(cwd);
    gitIn(cwd, 'add', '.');
    gitIn(cwd, 'commit', '--allow-empty', '-qm', 'fixture inputs');
  }
  if (setup.pending) {
    const { doc: current, metadata } = readChangeMetadata(file, name);
    current.set('quality_log', current.createNode([...(metadata.quality_log ?? []), {
      skill: 'prospec-escalation', date: '2026-10-05', result: 'WARN', warnings: [],
      escalation: { kind: 'trigger', station: setup.pending, event_id: 'event', trigger: 'station_retry_limit_exceeded' },
    }]));
    await writeChangeMetadataDoc(file, current, name);
  }
  return dir;
}

async function route(cwd: string) {
  const report: StatusReport = JSON.parse(await requireSuccess(cwd, ['status', '--json']));
  const change = report.changes.find(c => c.name === name);
  if (!change) throw new Error('Missing status for fixture');
  expect(resolvePauseAt(await readConfig(cwd), process.env, { aiProposedPremise: isAiProposedPremise(change.premise) })).toEqual([]);
  return { code: change.code, next: change.next };
}

async function withFixture<T>(setup: Setup, run: (cwd: string, dir: string) => Promise<T>): Promise<T> {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'prospec-routing-'));
  // Git writes also honor config, hooks and trace destinations outside the read-only fixedGitEnv policy.
  const inherited = Object.entries(process.env).filter(([key]) => /^GIT_/i.test(key));
  try {
    for (const [key] of inherited) delete process.env[key];
    process.env.GIT_CONFIG_NOSYSTEM = '1';
    process.env.GIT_CONFIG_GLOBAL = path.join(cwd, 'empty.gitconfig');
    const dir = await prepare(cwd, setup);
    return await run(cwd, dir);
  } finally {
    delete process.env.GIT_CONFIG_NOSYSTEM;
    delete process.env.GIT_CONFIG_GLOBAL;
    for (const [key, value] of inherited) if (value !== undefined) process.env[key] = value;
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

function state(dir: string) {
  const { metadata } = readChangeMetadata(path.join(dir, 'metadata.yaml'), name);
  const log = metadata.quality_log ?? [];
  return {
    status: metadata.status,
    scale: metadata.scale,
    tasks: fs.existsSync(path.join(dir, 'tasks.md')),
    review: !!metadata.review_provenance,
    test: !!metadata.test_provenance,
    verifyFile: fs.existsSync(path.join(dir, 'verify.md')),
    grades: log.filter(e => e.skill === 'prospec-verify' && e.grade).map(e => e.grade),
    verdicts: log.filter(e => e.verifier_verdict).map(e => e.skill),
  };
}

export type Observation = Awaited<ReturnType<typeof observe>>;

// Observe real service dispatch. A parser error cannot count as a gate refusing a write.
const targets = {
  tasks: async () => vi.spyOn(await import('../../../src/services/change-tasks.service.js'), 'execute'),
  implement: async () => vi.spyOn(await import('../../../src/services/change-status.service.js'), 'execute'),
  verify: async () => vi.spyOn(await import('../../../src/services/verify-record.service.js'), 'execute'),
  review: async () => vi.spyOn(await import('../../../src/services/check.service.js'), 'execute'),
  log: async () => vi.spyOn(await import('../../../src/services/change-log.service.js'), 'execute'),
  archive: async () => vi.spyOn(await import('../../../src/services/archive.service.js'), 'execute'),
  scale: async () => vi.spyOn(await import('../../../src/services/change-scale.service.js'), 'execute'),
};
export type Target = keyof typeof targets;

async function dispatch(cwd: string, target: Target, args: string[]) {
  const spy = await targets[target]();
  try {
    const result = await runCliInProcess(args, { cwd });
    expect(spy, result.stderr).toHaveBeenCalledTimes(1);
    if (target === 'review') expect(spy.mock.calls[0]?.[0]).toMatchObject({ recordReview: true });
    if (target === 'implement') expect(spy.mock.calls[0]?.[0]).toMatchObject({ to: 'implemented' });
    return result;
  } finally {
    spy.mockRestore();
  }
}

export async function observe(setup: Setup, target: Target, command: string[], precondition?: string[]) {
  return withFixture(setup, async (cwd, dir) => {
    const revision = fs.existsSync('.git') ? gitIn(process.cwd(), 'rev-parse', 'HEAD') : 'unversioned snapshot';
    const start = { state: state(dir), route: await route(cwd) };
    if (precondition) await requireSuccess(cwd, precondition);
    const before = precondition ? state(dir) : start.state;
    expect(before.scale).toBe(setup.backfill ? 'backfill' : 'standard');
    if (setup.status === 'story' || setup.status === 'plan') expect(before.tasks).toBe(false);
    if (setup.early) expect([before.review, before.test, before.verifyFile]).toEqual([false, false, false]);
    if (setup.backfill) expect(fs.existsSync(path.join(dir, 'backfill-draft.md'))).toBe(false);
    if (precondition) expect(before.grades.at(-1)).toBe('C');
    const initial = precondition ? await route(cwd) : start.route;
    if (setup.pending) expect(initial.code).toBe('ESCALATE_TO_HUMAN');
    if (setup.status === 'plan' || setup.status === 'tasks') expect(before.verdicts).toEqual([]);
    if (setup.status === 'implemented') {
      expect(before.review).toBe(false);
      expect(fs.existsSync(path.join(dir, 'review.md'))).toBe(false);
    }
    const original = fs.readFileSync(path.join(dir, 'metadata.yaml'), 'utf8');
    const result = await dispatch(cwd, target, command);
    const moved = !fs.existsSync(dir);
    const archive = path.join(cwd, '.prospec/archive');
    const bundles = fs.existsSync(archive) ? fs.readdirSync(archive).filter(entry => entry.endsWith('-' + name)) : [];
    expect(bundles).toHaveLength(moved ? 1 : 0);
    const destination = moved ? path.join(archive, bundles[0]!) : dir;
    const after = state(destination);
    const metadataChanged = fs.readFileSync(path.join(destination, 'metadata.yaml'), 'utf8') !== original;
    const next = moved ? null : await route(cwd);
    const refusal = result.exitCode === 0 ? undefined : (result.stderr || result.stdout).trim().slice(0, 400);
    let followUp;
    if (setup.removePlan) {
      const args = ['change', 'tasks'];
      const attempt = await dispatch(cwd, 'tasks', args);
      followUp = { command: args, exit: attempt.exitCode, after: state(dir), error: attempt.stderr,
        metadataChanged: fs.readFileSync(path.join(dir, 'metadata.yaml'), 'utf8') !== original };
    }
    return { revision, setup, start, precondition, before, route: initial, command, exit: result.exitCode,
      refusal, metadataChanged, moved, after, next, followUp };
  });
}
