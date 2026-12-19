import * as fs from 'node:fs';
import { vol } from 'memfs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readChangeMetadata } from '../../../src/lib/change-metadata.js';
import * as fsUtils from '../../../src/lib/fs-utils.js';
import { execute } from '../../../src/services/change-direction.service.js';

vi.mock('node:fs', async () => {
  const { fs } = await import('memfs');
  return { ...fs, default: fs };
});

const options = { cwd: '/repo', change: 'demo' };
const dir = '/repo/.prospec/changes/demo';
const path = dir + '/metadata.yaml';
const initial = 'name: demo\nstatus: plan\ncreated_at: today\n# preserve\nquality_log: []\n';
const read = () => readChangeMetadata(path, 'demo').metadata;
const request = { ...options, request: 'keep API: v1 # stable' };

beforeEach(() => {
  vi.stubEnv('PROSPEC_PAUSE_AT', 'plan');
  vol.fromJSON({ [path]: initial });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vol.reset();
});

describe('change direction', () => {
  it('appends the actual selection without changing the recommendation or quality results', async () => {
    const candidates = dir + '/candidates';
    const decision = JSON.stringify({
      recommended_option: 'option-a', graded_by: 'in-session', rationale: 'reuse',
      evaluation_matrix: ['blast_radius_complexity', 'constitution_layering', 'extensibility_simplicity']
        .map(dimension => ({ dimension, winner: 'tie', score_rationale: 'equal' })),
    });
    vol.fromJSON({
      [candidates + '/decision.json']: decision,
      ...Object.fromEntries(['option-a', 'option-b'].map(id => [candidates + '/' + id + '.json', JSON.stringify({
        id, title: id, overview: 'example', trade_offs: { pros: ['reuse'], cons: ['coupling'], blast_radius: 'cli' },
      })])),
    });
    const { requestId } = await execute(request);
    const choose = { ...options, requestId, note: 'B: #choice', select: 'option-b' };
    await expect(execute({ ...choose, select: 'hybrid' })).rejects.toThrow();
    await execute(choose);
    await expect(execute(choose)).rejects.toThrow();
    await expect(execute(request)).rejects.toThrow();
    const next = await execute({ ...request, newDecision: true });
    expect(next.requestId).not.toBe(requestId);
    await expect(execute(request)).rejects.toThrow();
    expect(read().plan_directions).toMatchObject([
      { request_id: requestId, scope: request.request, recommended_option: 'option-a' },
      { request_id: requestId, selected_option: 'option-b', note: choose.note },
      { request_id: next.requestId, new_decision: true },
    ]);
    expect(read().quality_log).toEqual([]);
    expect(fs.readFileSync(path, 'utf8')).toContain('# preserve');
    expect(fs.readFileSync(candidates + '/decision.json', 'utf8')).toBe(decision);
  });

  it('rejects superseded and stale replies without writing', async () => {
    const { requestId } = await execute(request);
    const reply = { ...options, requestId, select: 'plan', note: 'go' };
    const current = await execute({ ...request, request: 'revised' });
    await expect(execute(reply)).rejects.toThrow();
    vol.fromJSON({ [dir + '/candidates/decision.json']: '{}' });
    await expect(execute({ ...reply, ...current })).rejects.toThrow();
    expect(read().plan_directions).toHaveLength(2);
  });

  it.each([{}, { request: '  ' }, { request: 'a\nb' }, { request: 'x', note: 'y' },
    { select: 'plan' }, { select: 'plan', request: 'x' }])('rejects invalid inputs %j', async input => {
    await expect(execute({ ...options, ...input })).rejects.toThrow();
    expect(fs.readFileSync(path, 'utf8')).toBe(initial);
  });

  it('does not downgrade an unreadable comparison to a single plan', async () => {
    const readDirectory = fs.readdirSync;
    vi.spyOn(fs, 'readdirSync').mockImplementation((target, opts) => {
      if (target === dir + '/candidates') throw Object.assign(new Error('denied'), { code: 'EACCES' });
      return readDirectory(target, opts);
    });
    await expect(execute(request)).rejects.toThrow(/comparison/i);
    expect(fs.readFileSync(path, 'utf8')).toBe(initial);
  });

  it('rejects a routine request outside a pause', async () => {
    vi.stubEnv('PROSPEC_PAUSE_AT', 'none');
    await expect(execute(request)).rejects.toThrow();
    expect(fs.readFileSync(path, 'utf8')).toBe(initial);
  });

  it('rechecks comparison inputs inside the publication claim', async () => {
    const write = fsUtils.atomicWrite;
    vi.spyOn(fsUtils, 'atomicWrite').mockImplementationOnce(async (...args) => {
      vol.fromJSON({ [dir + '/candidates/decision.json']: '{}' });
      return write(...args);
    });
    await expect(execute(request)).rejects.toThrow();
    expect(fs.readFileSync(path, 'utf8')).toBe(initial);
  });
});
