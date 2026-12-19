import * as fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseDocument } from 'yaml';
import { sha256 } from '../../src/lib/repo-state.js';
import { PLAN_VERIFIER_DIMENSIONS, TASKS_VERIFIER_DIMENSIONS } from '../../src/types/station.js';
import { gitIn } from '../helpers/git-fixture.js';
import { usePrivateTmpdir } from '../helpers/private-tmpdir.js';
import { initPlan, passVerifier } from './helpers/planning.js';
import { runCliInProcess } from './helpers/run-cli.js';

const root = usePrivateTmpdir('verifier-confirmation');
vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

describe.each(['plan', 'tasks'] as const)('%s confirmations without a direction pause', station => {
  const isPlan = station === 'plan';
  const writers = isPlan ? [['change', 'tasks'], ['change', 'status', 'tasks']] : [['change', 'status', 'implemented']];
  const dimensions = Object.fromEntries((isPlan ? PLAN_VERIFIER_DIMENSIONS : TASKS_VERIFIER_DIMENSIONS)
    .map(name => [name, { result: 'PASS', rationale: 'Checked' }]));
  const full = { verdict: 'WARN', dimensions, mandatory: ['Correct the function name'], evidence: 'Full audit' };
  const replacement = { verdict: 'PASS', dimensions, evidence: 'Rechecked from scratch' };
  const reason = 'Correct all references to match the source';
  const decision = (id: string, resolution = reason) => ['--resolve-attempt', id, '--resolution', resolution];

  async function setup(limit: number) {
    vi.stubEnv('PROSPEC_PAUSE_AT', 'none');
    const cwd = fs.mkdtempSync(path.join(root, station));
    gitIn(cwd, 'init', '-q');
    const dir = await initPlan(cwd, 'standard');
    const run = (args: string[]) => runCliInProcess(args, { cwd });
    const success = async (args: string[]) => {
      const result = await run(args);
      expect(result.exitCode, result.stderr).toBe(0);
      return result.stdout;
    };
    if (limit !== 1) {
      const file = path.join(cwd, '.prospec.yaml');
      const config = parseDocument(fs.readFileSync(file, 'utf8'));
      config.setIn(['workflow', 'max_verifier_confirmations'], limit);
      fs.writeFileSync(file, config.toString());
    }
    if (!isPlan) {
      await passVerifier(cwd, 'plan');
      await success(['change', 'tasks']);
      fs.writeFileSync(path.join(dir, 'tasks.md'), '- [x] T1 Complete\n');
    }

    const metadata = () => fs.readFileSync(path.join(dir, 'metadata.yaml'));
    const log = ['change', 'log', '--skill', `prospec-${station}`];
    const report = (payload: object, flags: string[] = []) => {
      const file = path.join(cwd, 'verifier.json');
      fs.writeFileSync(file, JSON.stringify(payload));
      return [...log, '--verifier-report', file, ...flags];
    };
    const record = async (payload: object, flags?: string[]) =>
      JSON.parse(await success([...report(payload, flags), '--json']));
    const route = async () => JSON.parse(await success(['status', '--json'])).changes[0];
    const refuse = async (args: string[], remedy?: string) => {
      const before = metadata();
      const result = await run(args);
      expect(result.exitCode, args.join(' ')).toBe(1);
      if (remedy) expect(result.stderr).toContain(remedy);
      expect(metadata()).toEqual(before);
      if (isPlan) expect(fs.existsSync(path.join(dir, 'tasks.md'))).toBe(false);
    };
    const hash = (name: string) => sha256(fs.readFileSync(path.join(dir, name)));
    const confirm = (id: string, items: string[], mandatory: string[] = []) => ({
      kind: 'confirmation', base_attempt_id: id, fixes: items.map(item => ({ item, fixed: true })),
      diff_check: 'No edits', evidence: 'Checked the source and verified the false positive', verdict: 'WARN', mandatory,
      ...(isPlan
        ? { plan_sha256: hash('plan.md'), delta_sha256: hash('delta-spec.md'), spec_check: 'Checked affected clauses' }
        : { tasks_sha256: hash('tasks.md') }),
    });
    return { metadata, log, report, record, route, refuse, confirm, success };
  }

  it.each([1, 2])('halts with outstanding corrections at round %i and resumes only on a bound decision', async limit => {
    const { metadata, log, report, record, route, refuse, confirm, success } = await setup(limit);
    let payload: object = full;
    let current = await record(payload);
    const first = current.entry.attempt_id;
    const pending = ['Fix\u001b[31m the\nwrong\r\u2028name\u2029now', 'Correct the example'];
    for (let count = 0; count < limit; count++) {
      const { attempt_id: attemptId, mandatory } = current.entry;
      const confirmation = { attemptId, mandatory, count, limit, halted: false };
      expect(current.confirmation).toEqual(confirmation);
      expect(await route()).toMatchObject({ next: station, code: `${station.toUpperCase()}_VERIFIER_PENDING`, confirmation });
      for (const writer of writers) await refuse(writer, '--verifier-report');
      payload = confirm(attemptId, mandatory, count + 1 === limit ? pending : ['Fix the new citation']);
      await refuse(report(payload, decision(attemptId)));
      current = await record(payload);
    }
    const id = current.entry.attempt_id;
    const halted = { attemptId: id, mandatory: pending, count: limit, limit, halted: true };
    expect(current.confirmation).toEqual(halted);
    const before = metadata();
    const status = await route();
    expect(status).toMatchObject({ code: 'AWAITING_HUMAN_VERIFIER_DECISION', next: null, confirmation: halted });
    expect(status.nextSkill).toBeUndefined();
    expect(status.blockingGates.join(' ')).toContain('--resolve-attempt');
    expect(await record(full)).toMatchObject({ replay: true, confirmation: halted });
    for (const output of [await success(['status']), await success(report(payload))]) {
      expect(output).toContain('--resolve-attempt');
      expect(output).toContain('--resolution');
      expect(output).toContain(id);
      expect(output).toMatch(/Fix.*wrong.*name.*now/);
      expect(output).toContain(pending[1]);
      expect(output).not.toContain('\u001b[31m');
    }
    expect(metadata()).toEqual(before);
    for (const writer of writers) await refuse(writer, '--resolve-attempt');
    await refuse([...log, '--result', 'PASS', ...decision(id)]);
    await refuse(report(replacement), '--resolve-attempt');
    const next = confirm(id, pending, ['Fix the final citation']);
    for (const flags of [[], decision(first), ['--resolve-attempt', id], ['--resolution', reason], decision(id, ' ')]) {
      await refuse(report(next, flags));
    }
    const resolved = await record(next, decision(id));
    const latest = resolved.entry.attempt_id;
    expect(resolved.entry.verifier_resolution).toEqual({ attempt_id: id, reason });
    expect(resolved.confirmation).toMatchObject({ attemptId: latest, count: limit + 1, halted: true });
    const after = metadata();
    expect(await record(next, decision(id))).toMatchObject({ replay: true, confirmation: resolved.confirmation });
    expect(metadata()).toEqual(after);
    await refuse(report(replacement, decision(id)));
    const clear = limit === 1 ? { ...confirm(latest, next.mandatory), warnings: ['Advisory only'] } : replacement;
    expect((await record(clear, decision(latest))).confirmation).toBeUndefined();
    expect((await route()).next).toBe(isPlan ? 'tasks' : 'implement');
    await success(writers[0]!);
  });

  it('returns an unresolved fix to the full audit path', async () => {
    const { record, route, refuse, report, confirm } = await setup(1);
    const audit = await record(full);
    const next = confirm(audit.entry.attempt_id, full.mandatory);
    const failed = await record({
      ...next, verdict: 'FLAWS', evidence: 'Still incorrect', fixes: [{ item: full.mandatory[0], fixed: false }],
    });
    expect(failed.entry.result).toBe('FAIL');
    expect(await route()).toMatchObject({ next: station, code: `${station.toUpperCase()}_VERIFIER_FAILED` });
    await refuse(report(next));
    await record(replacement);
    expect((await route()).next).toBe(isPlan ? 'tasks' : 'implement');
  });
});
