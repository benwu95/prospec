import { expect, it } from 'vitest';
import { mergeProof, readMergeProof } from '../../../src/lib/merged-evidence.js';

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
