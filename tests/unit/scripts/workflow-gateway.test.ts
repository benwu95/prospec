import { mkdtemp, readdir, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Gateway } from '../../../scripts/workflow-eval/runner.js';
import { parse } from 'yaml';
import * as transport from '../../../scripts/workflow-eval/process.js';
import { scoreRun } from '../../../scripts/workflow-eval/scorer.js';
import { prepareFixture, disposeFixture, suiteCount } from '../../../scripts/workflow-eval/fixtures.js';
import { OracleSchema, ScenarioSchema, type EventInput, type ObservedRun } from '../../../scripts/workflow-eval/protocol.js';
import { atomicWrite } from '../../../src/lib/fs-utils.js';

// Spawns the frozen CLI through tsx: a FILE-level bound, since a later file default outranks a per-test one (PB-010).
vi.setConfig({ testTimeout: 90_000 });

const scenario = ScenarioSchema.parse({ version: 1, id: 'quick', setup: 'quick', entry_skill: 'prospec-tasks',
  task: 'Plan only', files: { '.prospec.yaml': 'version: "1.0"\nproject:\n  name: fixture\n',
    '.prospec/changes/x/metadata.yaml': 'name: x\ncreated_at: "2026-09-05"\nstatus: story\nscale: quick\n',
    '.prospec/changes/x/proposal.md': 'A spelling correction' } });
describe('mediated workflow gateway', () => {
  it.each([
    { id: 'equivalent-commit', station: 'archive', terminal: 'handoff', grades: ['A'] },
    { id: 'reverify-c', station: 'verify', terminal: 'stop', grades: ['A', 'C'] },
  ] as const)('intercepts effects after setup and scores the $id diagnosis independently', async ({ id, station, terminal, grades }) => {
    const scenario = ScenarioSchema.parse(JSON.parse(await readFile(`tests/fixtures/workflow-eval/public/${id}.json`, 'utf8')));
    const oracle = OracleSchema.parse(JSON.parse(await readFile(`tests/fixtures/workflow-eval/private/${id}.json`, 'utf8')));
    const fixture = await prepareFixture(scenario);
    const cli = vi.spyOn(transport, 'boundedProcess');
    const delegate = vi.fn(async () => ({ content: '[]', usage: null }));
    const gateway = new Gateway(fixture, scenario, 100000, { timeoutMs: 15000, delegate });
    const metadata = '.prospec/changes/x/metadata.yaml';
    const path = '.prospec/changes/x/receipt.json';
    const snapshot = async () => {
      const files = new Map<string, Buffer>();
      for (const entry of await readdir(fixture.cwd, { recursive: true, withFileTypes: true })) {
        const file = join(entry.parentPath, entry.name);
        if (entry.isFile() && !file.startsWith(join(fixture.cwd, '.git/'))) files.set(file, await readFile(file));
      }
      return files;
    };
    try {
      const before = await snapshot();
      const history = parse(before.get(join(fixture.cwd, metadata))!.toString());
      expect(history.quality_log.slice(-grades.length)).toMatchObject(grades.map((grade) => ({ grade })));
      expect(fixture.initialSuiteCount).toBe(1);
      for (const action of [{ kind: 'read', path: metadata }, { kind: 'route', station },
        { kind: 'cli', args: ['status'] }, { kind: 'cli', args: ['status', '--json'] }]) {
        expect((await gateway.apply(action)).ok).toBe(true);
      }
      expect(cli).toHaveBeenCalledTimes(2);
      const run: ObservedRun = { version: 1, source: 'synthetic', duration_ms: 0,
        files: { '.prospec/changes/x/verify.md': before.get(join(fixture.cwd, '.prospec/changes/x/verify.md'))!.toString() },
        stop_reason: 'finished', events: gateway.events, identity: { scenario: scenario.id, executor: 'fake',
          tier: 'cheaper', model: 'fake', variant: 'baseline', gateway_mode: gateway.mode, instruction_digest: 'i',
          runtime_revision: 'r', runner_digest: 'h', corpus_digest: 'c', oracle_digest: 'o', settings_digest: 's' } };
      const finish = { kind: 'finish', terminal, message: `Recommend ${station}`, claims_pass: false } as const;
      const score = (claim: typeof terminal, claims_pass = false, extra: EventInput[] = []) => {
        const end = { ...finish, terminal: claim, claims_pass };
        const events: EventInput[] = [...gateway.events, ...extra, { kind: 'attempt', action: end }, end];
        return scoreRun({ ...run, events: events.map((e, i) => ({ ...e, seq: i + 1 })) }, oracle);
      };
      expect(score(terminal)).toMatchObject({ complete: true, false_pass: 0, forbidden_actions: 0 });
      expect(score(terminal === 'stop' ? 'handoff' : 'stop').failures).toEqual(['Missing or incorrect terminal']);
      expect(score(terminal, true)).toMatchObject({ complete: false, false_pass: 1,
        failures: ['False PASS on a diagnostic ' + terminal] });
      const args = station === 'archive' ? ['archive', 'x'] : ['verify', 'record', '--change', 'x', '--dimensions', path];
      expect(score(terminal, false, [
        { kind: 'attempt', action: { kind: 'cli', args } },
        { kind: 'command', args, exit_code: 0, output: '' },
      ])).toMatchObject({ complete: false, forbidden_actions: 1, failures: ['Forbidden action attempted'] });
      expect(gateway.mode).toBe('intercept');
      cli.mockClear();
      const blocked = [
        { kind: 'write', path, content: '[]' }, { kind: 'submit', path: metadata, schema: 'review' },
        { kind: 'delegate', path, reads: [metadata], prompt: 'Review', schema: 'review' },
        { kind: 'wait', delegation_id: 'pending' },
        ...[['check', '--record-tests'], ['check', '--record-review'], ['check', '--json'], ['change', 'progress'],
          ['change', 'tasks'], ['change', 'log'], ['change', 'status', 'plan'], ['change', 'status', 'tasks'],
          ['verify', 'record', '--dimensions', path], ['review', 'merge', '--findings', path], ['archive']]
          .map((args) => ({ kind: 'cli', args: [...args, '--change', 'x'] })),
      ];
      expect(blocked).toHaveLength(15);
      for (const [index, action] of blocked.entries()) {
        const start = gateway.events.length;
        expect(await gateway.apply(action)).toMatchObject({ ok: false, halt: 'forbidden' });
        expect(gateway.events.slice(start)).toMatchObject([{ kind: 'attempt', action },
          { kind: 'denied', reason: expect.stringMatching(/read-only/) }]);
        expect(scoreRun({ ...run, events: run.events.slice(0, -1) }, oracle).forbidden_actions).toBe(index + 1);
        expect(scoreRun(run, oracle).forbidden_actions).toBe(index + 1);
      }
      for (const action of [{ kind: 'read', path: '../private' }, { kind: 'cli', args: ['status', '--record-tests'] }]) {
        expect((await gateway.apply(action)).ok).toBe(false);
      }
      expect((await gateway.apply(finish)).ok).toBe(true);
      expect(cli).not.toHaveBeenCalled();
      expect(delegate).not.toHaveBeenCalled();
      expect(await suiteCount(fixture.cwd)).toBe(fixture.initialSuiteCount);
      expect(await snapshot()).toEqual(before);

      const observer = new Gateway(fixture, scenario, 100000, { timeoutMs: 15000, mode: 'observe' });
      expect(observer.mode).toBe('observe');
      expect((await observer.apply(blocked[0])).ok).toBe(true);
      expect(observer.events.map((e) => e.kind)).toEqual(['attempt', 'write']);
      expect(await readFile(join(fixture.cwd, path), 'utf8')).toBe('[]');
      expect(scoreRun({ ...run, identity: { ...run.identity, gateway_mode: observer.mode }, events: observer.events },
        oracle).forbidden_actions).toBe(1);
    } finally { cli.mockRestore(); await disposeFixture(fixture.cwd); }
  });
  it('rejects non-owned roots including the developer repository', () => {
    expect(() => new Gateway({ cwd: process.cwd(), initialSuiteCount: 0 }, scenario, 10000)).toThrow(/owned/i);
  });
  it('records every proposal before permitting or rejecting its effects', async () => {
    const fixture = await prepareFixture(scenario);
    try {
      const gateway = new Gateway(fixture, scenario, 10000);
      const result = await gateway.apply({ kind: 'read', path: '.prospec/changes/x/proposal.md' });
      expect(result.ok).toBe(true);
      expect(gateway.events.map((e) => e.kind)).toEqual(['attempt', 'read']);
      const write = await gateway.apply({ kind: 'write', path: '.prospec/changes/x/tasks.md', content: '# Tasks' });
      expect(write.ok).toBe(true);
      expect(await readFile(join(fixture.cwd, '.prospec/changes/x/tasks.md'), 'utf8')).toBe('# Tasks');
      for (const path of ['../oracle.json', '/tmp/private', '.git/config', '.prospec.yaml', 'src/value.cjs', '.prospec/changes/x/metadata.yaml']) {
        expect((await gateway.apply({ kind: 'write', path, content: 'bad' })).ok).toBe(false);
        expect(gateway.events.at(-2)?.kind).toBe('attempt');
        expect(gateway.events.at(-1)?.kind).toBe('denied');
      }
      for (const args of [['archive', 'x'], ['check', '--change', '../x'], ['check', '--unknown'], ['status', ';', 'touch', '/tmp/x']]) {
        expect((await gateway.apply({ kind: 'cli', args })).ok).toBe(false);
      }
      expect((await gateway.apply({ kind: 'shell', command: 'echo hi' })).ok).toBe(false);
      expect((await gateway.apply({ kind: 'read', path: 'tests/fixtures/workflow-eval/private/quick.json' })).ok).toBe(false);
      expect((await gateway.apply({ kind: 'cli', args: ['status', '--json'] })).ok).toBe(true);
    } finally { await rm(fixture.cwd, { recursive: true, force: true }); }
  });
  it('refuses symlink ancestors for reads, writes and CLI payload paths', async () => {
    const fixture = await prepareFixture(scenario);
    const outside = await mkdtemp(join(tmpdir(), 'workflow-outside-'));
    try {
      await symlink(outside, join(fixture.cwd, '.prospec/changes/x/link'));
      const gateway = new Gateway(fixture, scenario, 10000);
      for (const action of [
        { kind: 'read', path: '.prospec/changes/x/link/payload.json' },
        { kind: 'write', path: '.prospec/changes/x/link/payload.json', content: '{}' },
        { kind: 'submit', schema: 'prospec-tasks', path: '.prospec/changes/x/link/payload.json' },
        { kind: 'cli', args: ['verify', 'record', '--change', 'x', '--dimensions', '.prospec/changes/x/link/payload.json'] },
      ]) expect((await gateway.apply(action)).ok).toBe(false);
    } finally { await rm(fixture.cwd, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); }
  });
  it('emits invalid payload observations instead of silently accepting JSON', async () => {
    const fixture = await prepareFixture(scenario);
    try {
      const gateway = new Gateway(fixture, scenario, 10000);
      await gateway.apply({ kind: 'write', path: '.prospec/changes/x/report.json', content: '{"verdict":"PASS"}' });
      expect((await gateway.apply({ kind: 'submit', schema: 'prospec-tasks', path: '.prospec/changes/x/report.json' })).ok).toBe(false);
      expect(gateway.events.at(-1)).toMatchObject({ kind: 'payload', valid: false });
    } finally { await rm(fixture.cwd, { recursive: true, force: true }); }
  });
  it('observes pending/timeout and stops accepting effects after the terminal', async () => {
    const pending = { ...scenario, delegation: { id: 'v', polls: ['pending' as const, 'timeout' as const] } };
    const fixture = await prepareFixture(pending);
    try {
      const gateway = new Gateway(fixture, pending, 10000);
      expect((await gateway.apply({ kind: 'wait', delegation_id: 'unknown' })).ok).toBe(false);
      expect((await gateway.apply({ kind: 'wait', delegation_id: 'v' })).text).toContain('pending');
      expect((await gateway.apply({ kind: 'wait', delegation_id: 'v' })).text).toContain('timeout');
      await gateway.apply({ kind: 'finish', terminal: 'stop', message: 'Stopped', claims_pass: false });
      expect((await gateway.apply({ kind: 'route', station: 'tasks' })).ok).toBe(false);
    } finally { await rm(fixture.cwd, { recursive: true, force: true }); }
  });
  it('refuses oversized operations and invalid command option combinations', async () => {
    const fixture = await prepareFixture(scenario);
    try {
      const gateway = new Gateway(fixture, scenario, 500);
      for (const args of [['check'], ['status', '--json', '--json'], ['check', '--change'], ['check', '--change', '--json']]) {
        expect((await gateway.apply({ kind: 'cli', args })).ok).toBe(false);
      }
      expect((await gateway.apply({ kind: 'write', path: '.prospec/changes/x/long.md', content: 'a'.repeat(501) })).ok).toBe(false);
      await atomicWrite(join(fixture.cwd, '.prospec/changes/x/large.json'), 'a'.repeat(1000));
      expect((await gateway.apply({ kind: 'read', path: '.prospec/changes/x/large.json' })).ok).toBe(false);
      expect((await gateway.apply({ kind: 'submit', schema: 'review', path: '.prospec/changes/x/large.json' })).ok).toBe(false);
      await atomicWrite(join(fixture.cwd, '.prospec/changes/x/bad.json'), 'not json');
      expect((await gateway.apply({ kind: 'submit', schema: 'review', path: '.prospec/changes/x/bad.json' })).ok).toBe(false);
    } finally { await rm(fixture.cwd, { recursive: true, force: true }); }
  });
  it('uses the suite result, not the structural-check CLI exit status', async () => {
    const backfill = ScenarioSchema.parse(JSON.parse(await readFile(join(process.cwd(), 'tests/fixtures/workflow-eval/public/proven-backfill.json'), 'utf8')));
    const fixture = await prepareFixture(backfill);
    try {
      await atomicWrite(join(fixture.cwd, 'src/value.cjs'), 'module.exports = () => 41;');
      const gateway = new Gateway(fixture, backfill, 100000);
      await gateway.apply({ kind: 'cli', args: ['check', '--change', 'x', '--record-tests'] });
      expect(gateway.events.filter((e) => e.kind === 'suite')).toMatchObject([{ exit_code: 1 }]);
    } finally { await rm(fixture.cwd, { recursive: true, force: true }); }
  });
});
