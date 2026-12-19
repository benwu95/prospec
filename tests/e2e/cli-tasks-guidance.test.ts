import * as fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readChangeMetadata } from '../../src/lib/change-metadata.js';
import { gitIn } from '../helpers/git-fixture.js';
import { usePrivateTmpdir } from '../helpers/private-tmpdir.js';
import { configureEvidenceInputs } from './helpers/evidence.js';
import { checkTransition, freezeScenarios, initPlan, passVerifier, recordVerifier } from './helpers/planning.js';
import { runCliInProcess } from './helpers/run-cli.js';

const root = usePrivateTmpdir('tasks-guidance');
vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

const finish = ['change', 'status', 'implemented'];
const advance = { exit: 0, status: 'implemented' } as const;
const implement = { code: 'LIFECYCLE_NEXT', next: 'implement' } as const;
const reminders = '- [ ] T2 [M] Notify\n- [ ] T3 [V] Check\n';
const done = '- [x] T1 Complete\n' + reminders;
const complete = { ...implement, gate: 'currently 1/1' };

async function run(cwd: string, ...args: string[]) {
  const result = await runCliInProcess(args, { cwd });
  expect(result.exitCode, result.stderr).toBe(0);
}

describe.each(['quick', 'standard', 'full'] as const)('Tasks guidance matrix (%s)', scale => {
  const base = path.join(root, scale);
  const name = scale === 'quick' ? 'quick' : 'pick-arch';
  const relative = path.join('.prospec/changes', name);

  beforeAll(async () => {
    fs.mkdirSync(base);
    gitIn(base, 'init', '-q');
    if (scale === 'quick') {
      await run(base, 'init', '--name', 'e2e', '--agents', 'claude');
      await run(base, 'change', 'story', name, '--no-related-modules', '--description', 'fixture');
      await run(base, 'change', 'scale', scale);
      await freezeScenarios(base, name);
    } else {
      vi.stubEnv('PROSPEC_PAUSE_AT', 'none');
      await initPlan(base, scale);
      await passVerifier(base, 'plan');
    }
    await run(base, 'change', 'tasks');
  });

  function fixture() {
    vi.stubEnv('PROSPEC_PAUSE_AT', 'plan');
    const cwd = fs.mkdtempSync(path.join(root, 'replay-'));
    gitIn(cwd, 'init', '-q');
    fs.copyFileSync(path.join(base, '.prospec.yaml'), path.join(cwd, '.prospec.yaml'));
    const dir = path.join(cwd, relative);
    fs.cpSync(path.join(base, relative), dir, { recursive: true });
    return { cwd, dir, metadata: () => readChangeMetadata(path.join(dir, 'metadata.yaml'), name).metadata };
  }

  const report = 'prospec change log --skill prospec-tasks --verifier-report <file>';
  const pending = { code: 'TASKS_VERIFIER_PENDING', next: 'tasks', gate: report } as const;
  const failed = { code: 'TASKS_VERIFIER_FAILED', next: 'tasks', gate: report } as const;
  const refuse = { exit: 1, remedy: report } as const;
  const limit = ['FLAWS', 'FLAWS', 'FLAWS'] as const;
  const escalated = { code: 'ESCALATE_TO_HUMAN', next: null, gate: 'Present the CLI exits' } as const;
  const retry = { code: 'LIFECYCLE_NEXT', next: 'tasks', gate: 'One new accepted attempt' } as const;
  const blocked = { exit: 1, remedy: 'prospec status' } as const;
  const histories = [
    ['missing report', [], pending, refuse],
    ['ordinary Exit Gate', ['note'], pending, refuse],
    ['passing report', ['PASS'], complete, advance],
    ['advisory report', ['WARN'], complete, advance],
    ['failure supersedes pass', ['PASS', 'FLAWS'], failed, refuse],
    ['ordinary note cannot fix failure', ['FLAWS', 'note'], failed, refuse],
    ['pass after revision', ['FLAWS', 'PASS'], complete, advance],
    ['warning after revision', ['FLAWS', 'WARN'], complete, advance],
    ['below retry limit', ['FLAWS', 'FLAWS'], failed, refuse],
    ['pending escalation at retry limit', limit, escalated, blocked],
    ['grant permits retry only', [...limit, 'grant'], retry, blocked],
    ['successful retry resolves event', [...limit, 'grant', 'PASS'], complete, advance],
  ] as const;

  for (const [label, actions, route, write] of histories) {
    it(label, async () => {
      const { cwd, dir } = fixture();
      fs.writeFileSync(path.join(dir, 'tasks.md'), done);
      for (const [index, action] of actions.entries()) {
        if (action === 'note' || action === 'grant') {
          const args = action === 'note' ? ['PASS'] : ['WARN', '--warning', 'Manual override: one fixture attempt'];
          await run(cwd, 'change', 'log', '--skill', 'prospec-tasks', '--result', ...args);
        } else {
          await recordVerifier(cwd, 'tasks', action, `audit ${index}`);
        }
      }
      await checkTransition(cwd, dir, { status: 'tasks', scale, ...route }, finish, write);
    });
  }

  const incomplete = { exit: 1, remedy: 'prospec change progress --complete' } as const;
  const retest = { exit: 1, remedy: `prospec check --record-tests --change ${name}` } as const;
  const lists = [
    ['unfinished', '- [ ] T1 Open\n' + reminders, 'currently 0/1', incomplete],
    ['finished', done, 'currently 1/1', advance],
    ['reminders only', reminders, 'no code tasks found', advance],
    ['missing list', null, 'tasks.md not found', { exit: 1, remedy: 'prospec change tasks' }],
  ] as const;

  for (const [label, tasks, gate, completion] of lists) {
    for (const evidence of ['no command', 'missing', 'passing', 'failed', 'stale'] as const) {
      it(`${label}, ${evidence}`, async () => {
        const { cwd, dir, metadata } = fixture();
        const file = path.join(dir, 'tasks.md');
        if (tasks === null) fs.unlinkSync(file);
        else fs.writeFileSync(file, tasks);
        await passVerifier(cwd, 'tasks');

        if (evidence !== 'no command') {
          fs.mkdirSync(path.join(cwd, 'prospec'));
          configureEvidenceInputs(cwd);
          gitIn(cwd, 'add', 'suite.cjs');
          if (evidence !== 'missing') {
            await run(cwd, 'check', '--record-tests');
            expect(metadata().test_attempt?.outcome).toBe('passed');
            if (evidence === 'stale') fs.appendFileSync(path.join(cwd, 'suite.cjs'), '\n');
            if (evidence === 'failed') {
              fs.writeFileSync(path.join(cwd, 'suite.cjs'), 'process.exitCode = 1;\n');
              await run(cwd, 'check', '--record-tests');
              expect(metadata().test_attempt?.outcome).toBe('failed');
            }
          }
        }

        const reasons = { missing: 'no test run recorded', failed: 'exited 1', stale: 'stale test run' };
        const write = evidence === 'no command' || evidence === 'passing' ? completion : retest;
        const result = await checkTransition(cwd, dir, { status: 'tasks', scale, ...implement, gate }, finish, write);
        if (evidence !== 'no command' && evidence !== 'passing') expect(result.stderr).toContain(reasons[evidence]);
        const warnings = metadata().quality_log?.filter(entry => entry.skill === 'prospec-test-gate');
        expect(warnings?.map(entry => entry.result)).toEqual(write.exit === 0 && evidence === 'no command' ? ['WARN'] : []);
      });
    }
  }
});
