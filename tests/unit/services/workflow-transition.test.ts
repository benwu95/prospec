import * as fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { vol } from 'memfs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderTemplate } from '../../../src/lib/template.js';
import { execute as plan } from '../../../src/services/change-plan.service.js';
import { execute as tasks } from '../../../src/services/change-tasks.service.js';
import { execute as route } from '../../../src/services/status.service.js';
import { execute as status } from '../../../src/services/change-status.service.js';
import { execute as scale } from '../../../src/services/change-scale.service.js';

vi.mock('node:fs', async () => {
  const { fs } = await import('memfs');
  return { ...fs, default: fs };
});
vi.mock('node:child_process', async (original) => ({
  ...(await import('../../helpers/no-child-process.js')).withoutSpawns(await original<typeof import('node:child_process')>()),
  execFileSync: vi.fn(),
}));
vi.mock('../../../src/lib/template.js', () => ({ renderTemplate: vi.fn() }));

const options = { cwd: '/repo', change: 'new-feature', force: true };
const dir = '/repo/.prospec/changes/new-feature';
const metadata = `${dir}/metadata.yaml`;
const config = '/repo/.prospec.yaml';
const direct = (to: 'plan' | 'tasks' | 'implemented') => status({ ...options, to });
const verifier = (station: string, verdict: 'PASS' | 'WARN' | 'FLAWS' = 'PASS', digest?: string) =>
  `  - { skill: prospec-${station}, date: "2026-01-01", result: ${verdict === 'FLAWS' ? 'FAIL' : verdict}, ` +
  `verifier_verdict: ${verdict}, warnings: []${digest ? `, audited_plan_digest: "${digest}"` : ''} }\n`;
const pending = `  - skill: prospec-escalation
    date: "2026-01-02"
    result: FAIL
    warnings: []
    escalation: { kind: trigger, event_id: e1, station: prospec-plan, trigger: station_retry_limit_exceeded }
  - skill: prospec-escalation
    date: "2026-01-03"
    result: WARN
    warnings: []
    escalation: { kind: override, event_id: e1, station: prospec-plan, grant_id: g1, reason: retry }
`;

function seed(from: string, weight: string, entries = '') {
  vol.fromJSON({
    [config]: 'project: { name: test }\n',
    [metadata]: `name: new-feature\ncreated_at: today\nstatus: ${from}\nscale: ${weight}\nrelated_modules: [services]\n` +
      (entries ? `quality_log:\n${entries}` : ''),
    [`${dir}/proposal.md`]: '# Story',
  });
}

beforeEach(() => {
  vi.mocked(renderTemplate).mockReturnValue('# Generated');
  vi.mocked(execFileSync).mockReturnValue('');
});
afterEach(() => {
  vol.reset();
  vi.restoreAllMocks();
});

async function refuses(run: () => Promise<unknown>, why: RegExp) {
  const before = vol.toJSON();
  await expect(run()).rejects.toThrow(why);
  expect(vol.toJSON()).toEqual(before);
}

describe('workflow admission before publication', () => {
  it.each([
    ['story', 'standard', 'tasks'], ['story', 'full', 'implemented'], ['plan', 'standard', 'implemented'],
    ['story', 'quick', 'plan'], ['story', 'backfill', 'tasks'], ['tasks', 'backfill', 'implemented'],
  ] as const)('refuses direct %s at %s → %s despite stray artifacts and results', async (from, weight, target) => {
    seed(from, weight, verifier('plan') + verifier('tasks'));
    fs.writeFileSync(`${dir}/plan.md`, '# Plan');
    fs.writeFileSync(`${dir}/tasks.md`, '- [x] T1 done');
    await refuses(() => direct(target), /Cannot advance/);
  });

  it.each([['standard', 'plan'], ['quick', 'tasks']] as const)(
    'requires the proposal and frozen acceptance on direct %s → %s', async (weight, target) => {
      seed('story', weight);
      fs.appendFileSync(metadata, 'acceptance: { version: 1, revisions: [] }\n');
      await refuses(() => direct(target), /acceptance scenarios have not been frozen/);
      seed('story', weight);
      fs.unlinkSync(`${dir}/proposal.md`);
      await refuses(() => direct(target), /proposal.md/);
    },
  );

  it.each(['plan', 'tasks'] as const)('requires %s.md even with a passing result', async (from) => {
    seed(from, 'standard', verifier(from));
    await refuses(() => direct(from === 'plan' ? 'tasks' : 'implemented'), new RegExp(`${from}.md`));
  });

  it.each(['missing', 'failed'] as const)('holds both tasks entrances and implementation on %s verifier evidence', async state => {
    const entries = (station: string) => state === 'missing' ? '' :
      verifier(station) + verifier(station, 'FLAWS');
    seed('plan', 'full', entries('plan'));
    fs.writeFileSync(`${dir}/plan.md`, '# Plan');
    fs.writeFileSync(`${dir}/tasks.md`, '- [x] T1 done');
    await refuses(() => tasks(options), /prospec-plan.*verifier/);
    await refuses(() => direct('tasks'), /prospec-plan.*verifier/);
    seed('tasks', 'quick', entries('tasks'));
    await refuses(() => direct('implemented'), /prospec-tasks.*verifier/);
  });

  it('does not turn a stray plan into a completed plan station', async () => {
    seed('story', 'standard', verifier('plan'));
    fs.writeFileSync(`${dir}/plan.md`, '# Stray plan');
    await refuses(() => tasks(options), /Cannot advance/);
  });

  it('lets a direct writer advance without sign-off even if the audited plan changed', async () => {
    seed('plan', 'standard', verifier('plan', 'WARN', 'a'.repeat(64)));
    fs.writeFileSync(`${dir}/plan.md`, '# Edited');
    fs.appendFileSync(config, 'workflow: { pause_at: [plan] }\n');
    const report = await route({ cwd: options.cwd, env: {} });
    expect(report.changes[0]).toMatchObject({ next: 'plan', code: 'PLAN_VERIFIER_PENDING' });
    expect(report.changes[0]?.reasons.join(' ')).toContain('changed after the plan verifier audited it');
    expect((await direct('tasks')).changed).toBe(true);
    expect(fs.readFileSync(metadata, 'utf8')).toContain('status: tasks');
  });

  it('uses the configured retry bound for a pending legacy event', async () => {
    seed('story', 'standard', verifier('tasks', 'FLAWS'));
    fs.appendFileSync(config, 'workflow: { max_station_retries: 1 }\n');
    await refuses(() => plan(options), /Pending escalation/);
    await refuses(() => direct('plan'), /Pending escalation/);
    fs.writeFileSync(config, 'project: { name: test }\nworkflow: { max_station_retries: 2 }\n');
    expect((await plan(options)).createdFiles).toHaveLength(2);
  });

  it('a pending grant blocks every advance but permits equal status and non-advancing regeneration', async () => {
    seed('story', 'standard', pending);
    await refuses(() => plan(options), /Pending escalation/);
    await refuses(() => direct('plan'), /Pending escalation/);
    seed('plan', 'standard', verifier('plan') + pending);
    expect((await plan(options)).createdFiles).toHaveLength(2);
    await refuses(() => direct('tasks'), /Pending escalation/);
    await refuses(() => tasks(options), /Pending escalation/);
    seed('tasks', 'standard', verifier('tasks') + pending);
    expect((await direct('tasks')).changed).toBe(false);
    expect((await tasks(options)).createdFiles).toHaveLength(1);
    await refuses(() => direct('implemented'), /Pending escalation/);
  });

  it.each([['standard', 'quick'], ['quick', 'full'], ['quick', 'backfill'], ['backfill', 'quick']] as const)(
    'blocks post-story scale %s → %s without conflicting files', async (from, target) => {
      seed('implemented', from);
      await refuses(() => scale({ ...options, scale: target }), /planning stations/);
    },
  );
  it('allows equivalent planning stations after story', async () => {
    seed('plan', 'standard');
    expect((await scale({ ...options, scale: 'full' })).changed).toBe(true);
  });
});

describe('workflow input rechecks', () => {
  it.each([['plan', plan, config], ['tasks', tasks, `${dir}/plan.md`]] as const)(
    'refuses changed inputs before publishing %s', async (target, run, input) => {
      seed(target === 'plan' ? 'story' : 'plan', 'standard', verifier('plan'));
      if (target === 'tasks') fs.writeFileSync(input, '# Original');
      const original = fs.readFileSync(metadata);
      vi.mocked(renderTemplate).mockImplementationOnce(() => {
        fs.appendFileSync(input, '# Concurrent');
        return '# Rendered';
      });
      await expect(run(options)).rejects.toThrow(/changed/);
      expect(fs.existsSync(`${dir}/${target}.md`)).toBe(false);
      expect(fs.readFileSync(metadata)).toEqual(original);
    },
  );

  it.each([
    ['status', () => direct('tasks'), `${dir}/plan.md`],
    ['implemented', () => direct('implemented'), `${dir}/tasks.md`],
    ['tasks', () => tasks(options), config],
    ['plan', () => plan(options), metadata],
    ['scale', () => scale({ ...options, scale: 'quick' }), `${dir}/delta-spec.md`],
  ] as const)('rechecks %s during claimed metadata staging', async (operation, run, input) => {
    const from = operation === 'status' || operation === 'tasks' ? 'plan' : operation === 'implemented' ? 'tasks' : 'story';
    seed(from, 'standard', from === 'story' ? '' : verifier(from));
    if (from === 'plan') fs.writeFileSync(`${dir}/plan.md`, '# Plan');
    if (from === 'tasks') fs.writeFileSync(`${dir}/tasks.md`, '- [x] T1 done');
    const original = fs.readFileSync(metadata, 'utf8');
    const write = fs.promises.writeFile;
    let injected = false;
    vi.spyOn(fs.promises, 'writeFile').mockImplementation(async (file, data, opts) => {
      await write(file, data, opts);
      if (String(file).startsWith(`${metadata}.tmp.`)) {
        injected = true;
        fs.appendFileSync(input, '# Concurrent');
      }
    });
    await expect(run()).rejects.toMatchObject({ details: { metadata_published: false } });
    expect(injected).toBe(true);
    expect(fs.readFileSync(metadata, 'utf8')).toBe(original + (input === metadata ? '# Concurrent' : ''));
  });
});

describe('backfill promotion', () => {
  beforeEach(() => {
    seed('story', 'backfill');
    fs.writeFileSync(`${dir}/backfill-draft.md`, '# Reviewed');
    fs.writeFileSync(`${dir}/delta-spec.md`, '# Delta');
  });

  it.each(['backfill-draft.md', 'proposal.md', 'delta-spec.md'])('requires %s', async file => {
    fs.unlinkSync(`${dir}/${file}`);
    await refuses(() => direct('implemented'), new RegExp(file));
  });

  it('checks the recorded modules and forbids hollow planning artifacts', async () => {
    fs.writeFileSync(metadata, fs.readFileSync(metadata, 'utf8').replace('[services]', '[]'));
    fs.writeFileSync(`${dir}/tasks.md`, '# Stray');
    fs.writeFileSync(`${dir}/plan.md`, '# Stray');
    await refuses(() => direct('implemented'), /plan.md.*tasks.md.*related_modules/);
  });

  it('refuses promotion when the trust-zone probe consistently fails', async () => {
    vi.mocked(execFileSync).mockImplementation((_, args) => {
      if (Array.isArray(args) && args.includes('status')) throw new Error('status unavailable');
      return '';
    });
    await refuses(() => direct('implemented'), /trust-zone cleanliness could not be verified.*status unavailable/);
  });

  it('rejects a dirty trust zone at admission and when it changes during the write', async () => {
    const git = vi.mocked(execFileSync);
    const dirty = ' M prospec/specs/features/story.md\n';
    git.mockImplementation((_, args) => Array.isArray(args) && args.includes('status') ? dirty : '');
    await refuses(() => direct('implemented'), /trust-zone path/);
    let probes = 0;
    git.mockImplementation((_, args) => Array.isArray(args) && args.includes('status') && ++probes > 1 ? dirty : '');
    await expect(direct('implemented')).rejects.toThrow(/Implementation inputs changed/);
    expect(probes).toBeGreaterThan(1);
    expect(fs.readFileSync(metadata, 'utf8')).toContain('status: story');
  });
});
