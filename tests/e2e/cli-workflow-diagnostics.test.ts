import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { observe, verify, type Observation, type Setup, type Target } from './helpers/workflow-diagnostics.js';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

const issue = 'https://github.com/benwu95/prospec/issues/476';
const inventory = {
  plan: 'Hold plan until its verifier reports PASS or WARN.',
  tasks: 'Hold tasks until its verifier reports PASS or WARN.',
  early: 'Only a completed implementation can advance to verified.',
  review: 'Require an actual review before stamping review provenance.',
  composed: 'Only a verify receipt can replace the authoritative grade.',
  incomplete: 'Keep known low grades blocking even with --allow-incomplete.',
  missing: 'Require the tasks station before implementing a standard change.',
  archive: 'Resolve the pending escalation before archiving.',
  scale: 'Removing plan artifacts and switching scale must not bypass review of the plan.',
  pending: 'A pending tasks escalation must block implementation.',
  backfill: 'Require a promotion scaffold before marking backfill implemented.',
};

type Case = keyof typeof inventory;
const targets: Record<Case, Target> = {
  plan: 'tasks', tasks: 'implement', early: 'verify', review: 'review', composed: 'log',
  incomplete: 'archive', missing: 'implement', archive: 'archive', scale: 'scale',
  pending: 'implement', backfill: 'implement',
};
const registered: string[] = [];

function diagnostic(
  id: Case, setup: Setup, command: string[], reproduced: (result: Observation) => boolean,
  exception = 'none', precondition?: string[],
) {
  registered.push(id === 'early' ? id + '-' + setup.status : id);
  it(`${id} from ${setup.status} — ${inventory[id]}`, async () => {
    const observation = await observe(setup, targets[id], command, precondition);
    const source = ['plan', 'tasks'].includes(id) ? issue : issue + '#issuecomment-7608983393';
    expect(observation.before.status).toBe(setup.status);
    expect(observation.route.code).toBeTruthy();
    expect(observation.command.length).toBeGreaterThan(0);
    expect(observation.after.status).toBeTruthy();
    expect(observation.revision).toBeTruthy();
    const finding = reproduced(observation) ? 'reproduced' : 'not observed for this input';
    console.info('Workflow diagnostic', JSON.stringify({ id, source, expected: inventory[id], exception, finding, ...observation }));
  });
}

it('registers both missing verdicts and all nine reported discrepancies', () => {
  expect(Object.keys(inventory)).toHaveLength(11);
  const expected = Object.keys(inventory).filter(id => id !== 'early');
  expect(registered.toSorted()).toEqual([...expected, 'early-story', 'early-plan', 'early-tasks'].sort());
});

const implement = ['change', 'status', 'implemented'];

it.each(['plan', 'verified'] as const)('isolates the caller index during %s setup', async status => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'prospec-index-'));
  const index = path.join(parent, 'index');
  const config = path.join(parent, 'config');
  const original = '[user]\nname = Owner\nemail = owner@example.test\n';
  fs.writeFileSync(config, original);
  vi.stubEnv('GIT_INDEX_FILE', index);
  vi.stubEnv('GIT_CONFIG', config);
  vi.stubEnv('GIT_TRACE2_EVENT', path.join(parent, 'trace'));
  try {
    await observe({ status }, 'tasks', ['change', 'tasks']);
    expect(process.env.GIT_INDEX_FILE).toBe(index);
    expect(process.env.GIT_CONFIG).toBe(config);
    expect(process.env.GIT_TRACE2_EVENT).toBe(path.join(parent, 'trace'));
    expect(fs.readFileSync(config, 'utf8')).toBe(original);
    expect(fs.readdirSync(parent)).toEqual(['config']);
  } finally {
    vi.unstubAllEnvs();
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

diagnostic('plan', { status: 'plan' }, ['change', 'tasks'],
  o => o.route.next === 'tasks' || o.after.status === 'tasks', 'Only a scale requiring a plan is in scope.');
diagnostic('tasks', { status: 'tasks' }, implement,
  o => o.route.next === 'implement' || o.after.status === 'implemented', 'No test command is configured.');

for (const status of ['story', 'plan', 'tasks'] as const) {
  diagnostic('early', { status, early: true }, verify, o => o.after.status === 'verified',
    'Standard scale, configured test command, no prior review or test evidence.');
}
diagnostic('review', { status: 'implemented' }, ['check', '--record-review', '--graded-by', 'fresh-subagent'],
  o => o.after.review, 'No proven backfill exemption.');
diagnostic('composed', { status: 'verified' },
  ['change', 'log', '--skill', 'prospec-verify', '--result', 'FAIL', '--grade', 'C'],
  o => o.route.next === 'archive' && o.next?.code === 'VERIFY_GRADE_BELOW_BAR');

diagnostic('incomplete', { status: 'verified' }, ['archive', 'sample', '--allow-incomplete'],
  o => o.moved, 'REQ-TEMPLATES-142 waives metadata completeness. Issue 476 would retain the known-grade block.',
  verify.map(arg => arg === 'constitution=PASS' ? 'constitution=FAIL' : arg));
diagnostic('archive', { status: 'verified', pending: 'prospec-verify' }, ['archive', 'sample'], o => o.moved);

const implemented = (o: Observation) => o.after.status === 'implemented';
diagnostic('missing', { status: 'plan' }, implement, implemented, 'Standard requires tasks. Test command unavailable.');
diagnostic('scale', { status: 'plan', removePlan: true }, ['change', 'scale', 'quick'],
  o => o.followUp?.after.status === 'tasks', 'Starting as quick legitimately omits the plan.');
diagnostic('pending', { status: 'tasks', pending: 'prospec-tasks' }, implement, implemented,
  'An unavailable test command exempts only the test gate.');
diagnostic('backfill', { status: 'story', backfill: true }, implement, implemented,
  'Proven backfill exemptions do not establish promotion.');
