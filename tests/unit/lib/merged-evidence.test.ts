import { expect, it } from 'vitest';
import type { ArchiveInputSet } from '../../../src/lib/archive-inputs.js';
import { assessMergedEvidence, mergeProof, readMergeProof } from '../../../src/lib/merged-evidence.js';
import { ProspecConfigSchema } from '../../../src/types/config.js';
import type { EvidenceStates } from '../../../src/types/drift-report.js';

const oid = 'b'.repeat(40);
const basis = { head: oid, tip: oid, ancestor: oid, paths: ['deleted'] };
const record = { digest: 'digest', scope_digest: 'scope', attempt_id: 'one' };

it('binds a proof to one original observation, target, attempt and kind', () => {
  const proof = mergeProof('x', 'test', basis, record);
  const linked = { ...record, ...proof };
  expect(readMergeProof('x', 'test', linked)).toEqual(basis);
  expect(() => readMergeProof('y', 'test', linked)).toThrow();
  expect(() => readMergeProof('x', 'review', linked)).toThrow();
  for (const change of [{ digest: 'new' }, { scope_digest: 'new' }, { attempt_id: 'new' },
    { merge_proof: { ...linked.merge_proof, paths: ['other'] } }, { merge_proof: null }]) {
    expect(() => readMergeProof('x', 'test', { ...linked, ...change })).toThrow();
  }
});

it('does not create proof for unlinked or empty observations', () => {
  expect(mergeProof('x', 'review', undefined, record)).toEqual({});
  expect(mergeProof('x', 'review', { ...basis, paths: [] }, record)).toEqual({});
  expect(mergeProof('x', 'review', basis, { ...record, attempt_id: undefined })).toEqual({});
});

it('names the setting that makes merge replay unavailable, before reading any evidence', () => {
  const identity = { fingerprintVersion: 'snapshot-v2', scope: 'repository-inputs-v2' } as const;
  const state = { digest: 'digest', clean: true };
  const states: EvidenceStates = { repository: state, test: { ...state, identity } };
  const unread = new Proxy({}, { get: () => { throw new Error('archive inputs were read'); } }) as ArchiveInputSet;
  const reasonFor = (test_evidence: Record<string, unknown> | undefined) => {
    const config = ProspecConfigSchema.parse({ project: { name: 'fixture' }, ...(test_evidence ? { test_evidence } : {}) });
    const { decisions } = assessMergedEvidence('/unused', { config, configBytes: Buffer.alloc(0), command: null }, states, unread, new Map([['x', oid]]));
    const decision = decisions.x!;
    expect(decision.review).toEqual({ reused: false, reason: decision.test.reason });
    return [decision.scope, decision.test.reason];
  };
  const change = { scope: 'change', base: 'refs/heads/trunk' };
  for (const repository of [undefined, { reuse_after_merge: true }, { scope: 'repository' }]) {
    expect(reasonFor(repository)).toEqual(['repository', 'Requires change scope']);
  }
  expect(reasonFor({ ...change, reuse_after_merge: false })).toEqual(['change', 'test_evidence.reuse_after_merge is false']);
  for (const enabled of [change, { ...change, reuse_after_merge: true }]) {
    expect(() => reasonFor(enabled)).toThrow('archive inputs were read');
  }
});
