import * as fs from 'node:fs';
import { vol } from 'memfs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DECISION_DIMENSIONS, PLAN_VERIFIER_DIMENSIONS, type PlanConfirmation } from '../../src/types/station.js';
import { readChangeMetadata } from '../../src/lib/change-metadata.js';
import { sha256 } from '../../src/lib/repo-state.js';
import { execute } from '../../src/services/change-log.service.js';

vi.mock('node:fs', async () => {
  const memfs = await import('memfs');
  return { ...memfs.fs, default: memfs.fs };
});

afterEach(() => {
  vi.restoreAllMocks();
  vol.reset();
});

const OPTIONS = { cwd: '/repo', change: 'cache-expiry', quiet: true };
const DIR = `/repo/.prospec/changes/${OPTIONS.change}`;
const META = `${DIR}/metadata.yaml`;
const CONFIG = '/repo/.prospec.yaml';
const REPORT = '/repo/report.json';
const CLAIM = `${DIR}/.metadata.yaml.write-claim`;
const SKILL = 'prospec-plan';
const metadata = () => vol.readFileSync(META, 'utf8');

function record(payload: object) {
  vol.writeFileSync(REPORT, JSON.stringify(payload));
  return execute({ ...OPTIONS, verifierReport: { skill: SKILL, path: REPORT } });
}

function audit(verdict: 'WARN' | 'FLAWS', evidence: string) {
  return {
    verdict, evidence,
    dimensions: Object.fromEntries(PLAN_VERIFIER_DIMENSIONS.map(name => [name,
      name === 'delta_spec' ? { result: verdict, rationale: evidence } : { result: 'PASS', rationale: 'No change' },
    ])),
  };
}

async function prepare(retries = 2): Promise<PlanConfirmation> {
  const delta = 'Expired entries must be evicted even when offline.\n';
  vol.fromJSON({
    [META]: `name: ${OPTIONS.change}\ncreated_at: 2026-12-01T00:00:00.000Z\nstatus: plan\nscale: full\n`,
    [CONFIG]: `version: "2.12.0"\nproject:\n  name: fixture\nworkflow:\n  max_station_retries: ${retries}\n`,
    [`${DIR}/proposal.md`]: 'Prevent stale cache hits.\n',
    [`${DIR}/plan.md`]: 'Expire entries during refresh.\n',
    [`${DIR}/delta-spec.md`]: delta,
    [`${DIR}/candidates/decision.json`]: JSON.stringify({
      recommended_option: 'option-a', graded_by: 'in-session', rationale: 'Keep the existing cache',
      evaluation_matrix: DECISION_DIMENSIONS.map(dimension => ({
        dimension, winner: 'option-a', score_rationale: 'Local change',
      })),
    }),
  });
  for (const id of ['option-a', 'option-b']) {
    vol.writeFileSync(`${DIR}/candidates/${id}.json`, JSON.stringify({
      id, title: id, overview: 'Cache expiry', trade_offs: { pros: [], cons: [], blast_radius: 'cache' },
    }));
  }
  const item = 'Cover offline expiry';
  const base = await record(audit('WARN', item));
  const plan = 'Expire entries on the next successful refresh.\n';
  vol.writeFileSync(`${DIR}/plan.md`, plan);
  return {
    kind: 'confirmation', base_attempt_id: base.entry.attempt_id!,
    plan_sha256: sha256(plan), delta_sha256: sha256(delta),
    fixes: [{ item, fixed: false }], verdict: 'FLAWS',
    diff_check: 'Only refresh timing changed', spec_check: 'Offline eviction remains unmet',
    evidence: 'The revised plan still requires a successful refresh.',
  };
}

it('counts a failed confirmation with full failures and consumes one grant only on a new accepted retry', async () => {
  const confirmation = await prepare();
  const failure = await record(confirmation);
  expect(failure.entry).toMatchObject({ verifier_kind: 'confirmation', verifier_verdict: 'FLAWS', result: 'FAIL' });
  expect(failure.escalation).toBeUndefined();
  const first = await record(audit('FLAWS', 'Offline reads still serve expired entries'));
  expect(first.escalation).toMatchObject({ ordinal: 1, trigger: 'station_retry_limit_exceeded' });
  const second = await record(audit('FLAWS', 'Refresh still depends on the network'));
  expect(second.escalation).toMatchObject({ ordinal: 2, recommended: 're-scope' });
  const retry = audit('FLAWS', 'No local clock check');
  const blocked = metadata();
  await expect(record(retry)).rejects.toMatchObject({ code: 'ESCALATION_REFUSED' });
  expect(metadata()).toBe(blocked);
  await execute({ ...OPTIONS, entry: {
    skill: SKILL, result: 'WARN', warnings: ['Manual override: developer approved one more audit'],
  } });
  const granted = metadata();
  expect(await record(confirmation)).toMatchObject({ replay: true, entry: failure.entry });
  expect(metadata()).toBe(granted);
  const accepted = await record(retry);
  expect(accepted.escalationHistory?.grants).toMatchObject([{
    event_id: second.escalation?.event_id, consumed_by: accepted.entry.attempt_id,
  }]);
  const consumed = metadata();
  await expect(record(audit('FLAWS', 'Expiry condition still missing'))).rejects.toMatchObject({ code: 'ESCALATION_REFUSED' });
  expect(metadata()).toBe(consumed);
});

it.each(['full', 'confirmation', 'signoff'])('never overwrites a newer FLAWS from a transient metadata read during %s', async kind => {
  const report = await prepare();
  const pass = { ...report, verdict: 'PASS', fixes: [{ item: 'Offline expiry', fixed: true }] };
  if (kind === 'signoff') await record(pass);
  const stale = String(metadata());
  await record(audit('FLAWS', 'Later review rejected this plan'));
  const latest = metadata();
  const read = fs.readFileSync;
  let reads = 0;
  vi.spyOn(fs, 'readFileSync').mockImplementation((file, options) =>
    file === META && ++reads === 2 ? stale : read(file, options));
  const operation = kind === 'signoff'
    ? execute({ ...OPTIONS, signoff: { skill: SKILL, option: 'option-a' } })
    : record(kind === 'full' ? audit('WARN', 'New report') : pass);
  await expect(operation).rejects.toMatchObject({ code: 'PREREQUISITE_ERROR' });
  expect(metadata()).toBe(latest);
});

describe.each(['full', 'confirmation'])('%s plan publication', kind => {
  it.each([META, CONFIG, REPORT, `${DIR}/plan.md`, `${DIR}/delta-spec.md`, `${DIR}/candidates/option-b.json`])(
    'refuses drift in %s while staging under the metadata claim', async target => {
      const confirmation = await prepare();
      const before = metadata();
      const write = fs.promises.writeFile;
      let changed = false;
      vi.spyOn(fs.promises, 'writeFile').mockImplementation(async (file, data, options) => {
        await write(file, data, options);
        if (String(file).startsWith(`${META}.tmp.`) && vol.existsSync(CLAIM)) {
          vol.appendFileSync(target, ' ');
          changed = true;
        }
      });
      await expect(record(kind === 'full' ? audit('FLAWS', 'Offline eviction missing') : confirmation))
        .rejects.toMatchObject({
          code: 'ESCALATION_REFUSED',
          details: { persistence: { accepted_persisted: false, event_persisted: false, grant_consumed: false } },
          cause: { name: 'MetadataWriteError', details: { metadata_published: false } },
        });
      expect(changed).toBe(true);
      expect(metadata()).toBe(target === META ? before + ' ' : before);
      expect(vol.existsSync(CLAIM)).toBe(false);
    },
  );
});

it('replays the committed failed confirmation and trigger after post-rename cleanup fails', async () => {
  const confirmation = await prepare(1);
  const remove = fs.promises.rmdir;
  vi.spyOn(fs.promises, 'rmdir').mockImplementation(async dir => {
    if (String(dir) === CLAIM) throw new Error('claim cleanup failed');
    await remove(dir);
  });
  await expect(record(confirmation)).rejects.toMatchObject({
    code: 'ESCALATION_REFUSED',
    details: { persistence: { accepted_persisted: true, event_persisted: true, grant_consumed: false } },
    cause: { name: 'MetadataWriteError', details: { metadata_published: true } },
  });
  const committed = metadata();
  const log = readChangeMetadata(META, OPTIONS.change).metadata.quality_log;
  const attempt = log?.[1]?.attempt_id;
  expect(attempt).toEqual(expect.any(String));
  expect(log).toMatchObject([
    { verifier_kind: 'full' },
    { verifier_kind: 'confirmation', result: 'FAIL', accepted: { request_id: attempt } },
    { escalation: { kind: 'trigger', event_id: `retry:${attempt}` } },
  ]);
  expect(await record(confirmation)).toMatchObject({
    replay: true, entry: { attempt_id: attempt }, escalation: { ordinal: 1, event_id: `retry:${attempt}` },
  });
  expect(metadata()).toBe(committed);
});
