import {
  readEvidenceIdentity, recognizedEvidenceScope, type EvidenceScope, type TestEvidenceExemption,
} from '../types/evidence-scope.js';

export function describeEvidenceScope(
  configured: 'repository' | 'change' | undefined,
  metadata: Record<string, unknown>,
  facts: { scopeDigest?: string; provenBackfill?: boolean; testExemption?: TestEvidenceExemption } = {},
): EvidenceScope | undefined {
  if (configured !== 'change') return undefined;
  const { review_provenance: review, test_provenance: test } = metadata;
  const identity = (value: unknown) => readEvidenceIdentity((value ?? {}) as Record<string, unknown>);
  return {
    configured,
    review: review === undefined ? 'missing' : recognizedEvidenceScope(identity(review), 'review'),
    test: test === undefined ? 'missing' : recognizedEvidenceScope(identity(test), 'test'),
    ...(facts.scopeDigest && { scope_digest: facts.scopeDigest }),
    ...(facts.provenBackfill && { review_exemption: 'proven-backfill' }),
    ...(facts.testExemption && { test_exemption: facts.testExemption }),
  };
}
