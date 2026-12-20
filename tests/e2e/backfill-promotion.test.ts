import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { gitIn, imageOf } from '../helpers/git-fixture.js';
import { runCliInProcess } from './helpers/run-cli.js';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

it('promotes a reviewed draft in place without creating a normal story or touching the trust zone', async () => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'promote-'));
  const run = (...args: string[]) => runCliInProcess(args, { cwd });
  const name = 'document-widget';
  const dir = path.join(cwd, '.prospec/changes', name);
  const draft = '**Feature:** widget\n**Story:** US-1\n- WHEN opened THEN list widgets.\n';
  const start = () => run('change', 'story', name, '--from-backfill-draft', '--related-module', 'widgets');
  try {
    gitIn(cwd, 'init', '-q');
    expect((await run('init', '--name', 'demo', '--agents', 'codex')).exitCode).toBe(0);
    gitIn(cwd, 'add', '.');
    gitIn(cwd, 'commit', '-qm', 'initial');
    const trust = path.join(cwd, 'prospec');
    const before = imageOf(trust);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'backfill-draft.md'), draft);
    expect((await run('validate', 'backfill-draft', '--change', name)).exitCode).toBe(0);
    const started = await start();
    expect(started.exitCode, started.stderr).toBe(0);
    const status = async () => JSON.parse((await run('status', '--json')).stdout);
    expect((await status()).changes[0].code).toBe('PROMOTION_INCOMPLETE');
    writeFileSync(path.join(dir, 'proposal.md'), '# Widgets\n' + draft);
    expect((await run('change', 'status', 'implemented', '--change', name)).exitCode).toBe(1);
    writeFileSync(path.join(dir, 'delta-spec.md'), '## ADDED\n\n### REQ-WIDGET-001: List widgets\n\n' + draft);
    const result = await run('change', 'status', 'implemented', '--change', name);
    expect(result.exitCode, result.stderr).toBe(0);
    expect((await run('validate', 'promote-scaffold', '--change', name)).exitCode).toBe(0);
    const promoted = imageOf(dir);
    expect((await start()).exitCode).toBe(1);
    expect(imageOf(dir)).toEqual(promoted);
    expect(readdirSync(dir).sort()).toEqual(['backfill-draft.md', 'delta-spec.md', 'metadata.yaml', 'proposal.md']);
    expect(readFileSync(path.join(dir, 'backfill-draft.md'), 'utf8')).toBe(draft);
    expect(parse(readFileSync(path.join(dir, 'metadata.yaml'), 'utf8'))).toMatchObject({
      name, status: 'implemented', scale: 'backfill', related_modules: ['widgets'],
    });
    const report = await status();
    expect(report.backfillDrafts).toBeUndefined();
    expect(report.changes[0]).toMatchObject({ name, current: 'promote', status: 'implemented' });
    expect(imageOf(trust)).toEqual(before);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
