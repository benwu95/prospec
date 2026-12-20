import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execute as status } from '../../src/services/status.service.js';
import { gitIn, imageOf } from '../helpers/git-fixture.js';
import { runCliInProcess } from '../e2e/helpers/run-cli.js';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

describe('status service integration — read-only purity over 10 consecutive runs (T18, REQ-SERVICES-070)', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'status-integration-'));
    mkdirSync(path.join(root, '.prospec', 'changes', 'add-auth'), { recursive: true });
    mkdirSync(path.join(root, 'prospec', 'ai-knowledge'), { recursive: true });

    writeFileSync(
      path.join(root, '.prospec.yaml'),
      'project:\n  name: test-proj\nworkflow:\n  max_station_retries: 3\n',
    );

    const initialMetadata = [
      'name: add-auth',
      'created_at: 2026-01-01T00:00:00.000Z',
      'status: verified',
      'scale: standard',
      'quality_log:',
      '  - skill: prospec-verify',
      '    date: 2026-01-02T00:00:00.000Z',
      '    result: PASS',
      '    warnings: []',
      '    grade: A',
      '  - skill: prospec-verify',
      '    date: 2026-01-03T00:00:00.000Z',
      '    result: FAIL',
      '    warnings: []',
      '    grade: C',
      '  - skill: prospec-verify',
      '    date: 2026-01-04T00:00:00.000Z',
      '    result: FAIL',
      '    warnings: []',
      '    grade: C',
      '  - skill: prospec-verify',
      '    date: 2026-01-05T00:00:00.000Z',
      '    result: FAIL',
      '    warnings: []',
      '    grade: C',
      '',
    ].join('\n');

    writeFileSync(
      path.join(root, '.prospec', 'changes', 'add-auth', 'metadata.yaml'),
      initialMetadata,
    );
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([false, true])('lists standalone drafts without writing (mixed: %s)', async (mixed) => {
    gitIn(root, 'init', '-q');
    const changes = path.join(root, '.prospec/changes');
    if (mixed) mkdirSync(path.join(changes, 'broken'));
    else rmSync(path.join(changes, 'add-auth'), { recursive: true });
    for (const name of ['zebra', 'apple']) {
      mkdirSync(path.join(changes, name));
      writeFileSync(path.join(changes, name, 'backfill-draft.md'),
        '**Feature:** example\n**Story:** US-1\n' + (name === 'apple' ? '[NEEDS CLARIFICATION]' : ''));
    }
    const before = imageOf(changes);
    const run = (...args: string[]) => runCliInProcess(['status', ...args], { cwd: root });
    const human = await run();
    const json = await run('--json');
    expect([human.exitCode, json.exitCode]).toEqual([0, 0]);
    const report = JSON.parse(json.stdout);
    expect(report).toMatchObject({
      clean: false, verifiedCount: Number(mixed),
      backfillDrafts: ['apple', 'zebra'].map(name => ({ name, action: 'review-backfill-draft' })),
      changes: mixed ? [{ name: 'add-auth', code: 'ESCALATE_TO_HUMAN' }] : [],
      errors: mixed ? [{ name: 'broken', error: 'metadata.yaml missing' }] : [],
    });
    expect(human.stdout).toMatch(/apple[\s\S]+zebra/);
    expect(human.stdout).toContain('prospec-backfill-spec');
    expect(human.stdout.includes('metadata.yaml missing')).toBe(mixed);
    expect(human.stdout.includes('add-auth')).toBe(mixed);
    expect(imageOf(changes)).toEqual(before);
  });

  it('runs status 10 consecutive times and leaves metadata.yaml byte-identical', async () => {
    const metadataPath = path.join(root, '.prospec', 'changes', 'add-auth', 'metadata.yaml');
    const baselineBytes = readFileSync(metadataPath);

    for (let i = 0; i < 10; i++) {
      const report = await status({ cwd: root });
      expect(report.clean).toBe(false);
      expect(report.changes.length).toBe(1);
      expect(report.changes[0]?.code).toBe('ESCALATE_TO_HUMAN');
      expect(report.changes[0]?.next).toBeNull();

      const currentBytes = readFileSync(metadataPath);
      expect(currentBytes.equals(baselineBytes)).toBe(true);
    }
  });
});
