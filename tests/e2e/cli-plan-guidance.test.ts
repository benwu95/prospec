import * as fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { parseDocument } from 'yaml';
import { gitIn } from '../helpers/git-fixture.js';
import { usePrivateTmpdir } from '../helpers/private-tmpdir.js';
import { checkTransition, initPlan, recordVerifier } from './helpers/planning.js';
import { runCliInProcess } from './helpers/run-cli.js';

const root = usePrivateTmpdir('plan-guidance');
vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

describe('Plan guidance matrix', () => {
  const report = 'prospec change log --skill prospec-plan --verifier-report <file>';
  const pending = { code: 'PLAN_VERIFIER_PENDING', next: 'plan', gate: report } as const;
  const failed = { code: 'PLAN_VERIFIER_FAILED', next: 'plan', gate: report } as const;
  const escalated = { code: 'ESCALATE_TO_HUMAN', next: null, gate: 'Present the CLI exits' } as const;
  const retry = { code: 'LIFECYCLE_NEXT', next: 'plan', gate: 'One new accepted attempt' } as const;
  const ready = { code: 'LIFECYCLE_NEXT', next: 'tasks', gate: 'tasks.md created' } as const;
  const refuse = { exit: 1, remedy: report } as const;
  const blocked = { exit: 1, remedy: 'prospec status' } as const;
  const advance = { exit: 0, status: 'tasks' } as const;
  const log = ['change', 'log', '--skill', 'prospec-plan'];

  const twice = ['FLAWS', 'FLAWS'] as const;
  const limit = [...twice, 'FLAWS'] as const;
  const grant = [...limit, 'grant'] as const;
  const signed = ['PASS', 'sign'] as const;
  const edited = [...signed, 'plan.md'] as const;
  const audited = [...edited, 'WARN'] as const;
  const cases = [
    ['missing report', [], pending, 'pause', refuse],
    ['ordinary Exit Gate', ['note', 'advice'], pending, 'pause', refuse],
    ['pass', ['PASS'], ready, 'pause', advance],
    ['warning', ['WARN'], ready, 'pause', advance],
    ['failure supersedes pass', ['PASS', 'FLAWS'], failed, failed, refuse],
    ['Exit Gate cannot reset failure', ['FLAWS', 'note'], failed, failed, refuse],
    ['pass supersedes failure', ['FLAWS', 'PASS'], ready, 'pause', advance],
    ['warning supersedes failure', ['FLAWS', 'WARN'], ready, 'pause', advance],
    ['below retry limit', twice, failed, failed, refuse],
    ['pending escalation at retry limit', limit, escalated, escalated, blocked],
    ['grant permits retry only', grant, retry, retry, blocked],
    ['successful retry resolves event', [...grant, 'PASS'], ready, 'pause', advance],
    ['signed', signed, ready, ready, advance],
    ['edited plan', edited, ready, 'pause', advance],
    ['edited delta', [...signed, 'delta-spec.md'], ready, 'pause', advance],
    ['new report supersedes signature', [...signed, 'WARN'], ready, 'pause', advance],
    ['re-audited edit', audited, ready, 'pause', advance],
    ['re-signed edit', [...audited, 'sign'], ready, ready, advance],
    ['legacy signature on stamped report', [...signed, 'legacy signoff'], ready, 'pause', advance],
    ['legacy signature and report', [...signed, 'legacy both'], ready, ready, advance],
  ] as const;

  describe.each(['standard', 'full'] as const)('%s', scale => {
    const base = path.join(root, scale);
    beforeAll(async () => {
      fs.mkdirSync(base);
      gitIn(base, 'init', '-q');
      await initPlan(base, scale);
    });

    const pause = {
      code: 'AWAITING_HUMAN_PLAN_SIGNOFF', next: null,
      gate: 'prospec change direction --request',
    } as const;
    for (const [label, actions, off, on, write] of cases) {
      it(label, async () => {
        const tmpDir = fs.mkdtempSync(path.join(root, 'replay-'));
        gitIn(tmpDir, 'init', '-q');
        fs.copyFileSync(path.join(base, '.prospec.yaml'), path.join(tmpDir, '.prospec.yaml'));
        const relative = '.prospec/changes/pick-arch';
        const dir = path.join(tmpDir, relative);
        fs.cpSync(path.join(base, relative), dir, { recursive: true });
        const file = path.join(dir, 'metadata.yaml');
        vi.stubEnv('PROSPEC_PAUSE_AT', 'none');
        for (const [index, action] of actions.entries()) {
          switch (action) {
            case 'PASS': case 'WARN': case 'FLAWS':
              await recordVerifier(tmpDir, 'plan', action, `audit ${index}`);
              break;
            case 'plan.md': case 'delta-spec.md':
              fs.appendFileSync(path.join(dir, action), '\nEdited after sign-off.\n');
              break;
            case 'legacy signoff': case 'legacy both': {
              const doc = parseDocument(fs.readFileSync(file, 'utf8'));
              const last = doc.toJS().quality_log.length - 1;
              expect(doc.deleteIn(['quality_log', last, 'signoff_plan_digest'])).toBe(true);
              if (action === 'legacy both') {
                expect(doc.deleteIn(['quality_log', last - 1, 'audited_plan_digest'])).toBe(true);
              }
              fs.writeFileSync(file, doc.toString());
              break;
            }
            default: {
              const args = {
                note: ['--result', 'PASS'],
                advice: ['--result', 'WARN', '--warning', 'Follow up during implementation'],
                grant: ['--result', 'WARN', '--warning', 'Manual override: authorize one fixture attempt'],
                sign: ['--signoff', scale === 'full' ? 'option-a' : 'plan'],
              }[action];
              const result = await runCliInProcess([...log, ...args], { cwd: tmpDir });
              expect(result.exitCode, result.stderr).toBe(0);
            }
          }
        }

        // Replay each writer against the same audit history, including any pending grant.
        const fixture = path.join(tmpDir, 'fixture');
        fs.renameSync(dir, fixture);
        for (const [setting, route] of [['none', off], ['plan', on]] as const) {
          vi.stubEnv('PROSPEC_PAUSE_AT', setting);
          for (const command of [['change', 'tasks'], ['change', 'status', 'tasks']]) {
            fs.cpSync(fixture, dir, { recursive: true });
            const expected = route === 'pause' ? { exit: 1, remedy: 'change direction' } as const : write;
            await checkTransition(tmpDir, dir, {
              status: 'plan', scale, ...(route === 'pause' ? pause : route),
            }, command, expected);
            expect(fs.existsSync(path.join(dir, 'tasks.md'))).toBe(expected.exit === 0 && command[1] === 'tasks');
            fs.rmSync(dir, { recursive: true });
          }
        }
      });
    }
  });
});
