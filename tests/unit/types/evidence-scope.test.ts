import { describe, expect, it } from 'vitest';
import { EvidenceScopeSchema, readEvidenceIdentity, recognizedEvidenceScope } from '../../../src/types/evidence-scope.js';

describe('change evidence scope projection', () => {
  const digest = 'a'.repeat(64);
  const scoped = {
    fingerprintVersion: 'change-test-v1', scope: 'change-inputs-v1', scopeDigest: digest,
    testPolicy: { version: 2, scope_digest: digest },
  };

  it('extracts only identity fields without upgrading unknown values', () => {
    expect(readEvidenceIdentity({
      fingerprint_version: scoped.fingerprintVersion, scope: scoped.scope, scope_digest: digest,
      test_policy: scoped.testPolicy, digest: 'unrelated',
    })).toEqual(scoped);
    expect(readEvidenceIdentity({ scope: 5, test_policy: null })).toEqual({
      fingerprintVersion: '', scope: '', testPolicy: null,
    });
  });

  it('recognizes only matching change kinds, digests and closed policies', () => {
    expect(recognizedEvidenceScope(scoped, 'test')).toBe(scoped.scope);
    expect(recognizedEvidenceScope(scoped, 'review')).toBe('unsupported');
    const review = { fingerprintVersion: 'change-review-v1', scope: scoped.scope, scopeDigest: digest };
    expect(recognizedEvidenceScope(review, 'review')).toBe(scoped.scope);
    expect(recognizedEvidenceScope({ ...review, scopeDigest: 'unknown' }, 'review')).toBe('unsupported');
    for (const patch of [{ scope: 'future' }, { fingerprintVersion: 'future' }, { scopeDigest: 'b'.repeat(64) },
      { testPolicy: { ...scoped.testPolicy, extra: true } }, { testPolicy: null }]) {
      expect(recognizedEvidenceScope({ ...scoped, ...patch }, 'test')).toBe('unsupported');
    }
  });

  it('retains repository scope and the test-only Knowledge policy', () => {
    const repo = { fingerprintVersion: 'snapshot-v2', scope: 'repository-inputs-v2' };
    const knowledge = { fingerprintVersion: 'test-inputs-v1', scope: 'repository-inputs-without-knowledge-v1',
      testPolicy: { version: 1, excluded_path: 'prospec/ai-knowledge' } };
    expect(recognizedEvidenceScope(repo, 'review')).toBe(repo.scope);
    expect(recognizedEvidenceScope(repo, 'test')).toBe(repo.scope);
    expect(recognizedEvidenceScope({ ...repo, testPolicy: null }, 'test')).toBe('unsupported');
    expect(recognizedEvidenceScope(knowledge, 'test')).toBe(knowledge.scope);
    expect(recognizedEvidenceScope(knowledge, 'review')).toBe('unsupported');
    expect(recognizedEvidenceScope({ ...knowledge, testPolicy: scoped.testPolicy }, 'test')).toBe('unsupported');
  });

  it('distinguishes configured scope from known records, omissions and unsupported identities', () => {
    const scope = { configured: 'change', review: 'repository-inputs-v2', test: 'missing' };
    expect(EvidenceScopeSchema.parse(scope)).toEqual(scope);
    expect(EvidenceScopeSchema.safeParse({ ...scope, review: 'unsupported', test: 'change-inputs-v1', scope_digest: 'a'.repeat(64) }).success).toBe(true);
    expect(EvidenceScopeSchema.safeParse({ ...scope, scope_digest: 'not-a-digest' }).success).toBe(false);
    expect(EvidenceScopeSchema.safeParse({ ...scope, review: 'current' }).success).toBe(false);
    expect(EvidenceScopeSchema.safeParse({ ...scope, fresh: true }).success).toBe(false);
  });

  it('carries only explicit exemptions beside the actual records', () => {
    const scope = { configured: 'change', review: 'missing', test: 'missing', review_exemption: 'proven-backfill' };
    for (const test_exemption of ['proven-backfill', 'no-command']) {
      expect(EvidenceScopeSchema.safeParse({ ...scope, test_exemption }).success).toBe(true);
    }
    expect(EvidenceScopeSchema.safeParse({ ...scope, test_exemption: 'skip' }).success).toBe(false);
  });
});
