import { z } from 'zod';
import {
  CHANGE_EVIDENCE_SCOPE, CHANGE_REVIEW_FINGERPRINT_VERSION, CHANGE_TEST_FINGERPRINT_VERSION,
  EVIDENCE_SCOPE, FINGERPRINT_VERSION, TEST_EVIDENCE_SCOPE, TEST_FINGERPRINT_VERSION,
  ScopeDigestSchema, TestPolicySchema, type TestEvidenceIdentity,
} from './change.js';

const reviewScopes = [EVIDENCE_SCOPE, CHANGE_EVIDENCE_SCOPE, 'missing', 'unsupported'] as const;
export const TEST_EVIDENCE_EXEMPTIONS = ['no-command', 'proven-backfill'] as const;
export type TestEvidenceExemption = (typeof TEST_EVIDENCE_EXEMPTIONS)[number];

export const EvidenceScopeSchema = z.strictObject({
  configured: z.literal('change'),
  review: z.enum(reviewScopes),
  test: z.enum([...reviewScopes, TEST_EVIDENCE_SCOPE]),
  scope_digest: ScopeDigestSchema.optional(),
  review_exemption: z.literal('proven-backfill').optional(),
  test_exemption: z.enum(TEST_EVIDENCE_EXEMPTIONS).optional(),
});
export type EvidenceScope = z.infer<typeof EvidenceScopeSchema>;

export function evidenceScopeLabel(scope: EvidenceScope): string {
  return [
    `configured=${scope.configured}`, `review=${scope.review}`, `test=${scope.test}`,
    ...(scope.review_exemption ? [`review exemption=${scope.review_exemption}`] : []),
    ...(scope.test_exemption ? [`test exemption=${scope.test_exemption}`] : []),
  ].join(' · ');
}

export function readEvidenceIdentity(value: Record<string, unknown>): TestEvidenceIdentity {
  return {
    fingerprintVersion: typeof value.fingerprint_version === 'string' ? value.fingerprint_version : '',
    scope: typeof value.scope === 'string' ? value.scope : '',
    ...(typeof value.scope_digest === 'string' ? { scopeDigest: value.scope_digest } : {}),
    ...(value.test_policy !== undefined ? { testPolicy: value.test_policy } : {}),
  };
}

type RecordedScope = Exclude<EvidenceScope['test'], 'missing'>;

export function recognizedEvidenceScope(value: TestEvidenceIdentity, kind: 'review'): Exclude<RecordedScope, typeof TEST_EVIDENCE_SCOPE>;
export function recognizedEvidenceScope(value: TestEvidenceIdentity, kind: 'review' | 'test'): RecordedScope;
export function recognizedEvidenceScope(value: TestEvidenceIdentity, kind: 'review' | 'test'): RecordedScope {
  const { fingerprintVersion, scope, testPolicy } = value;
  if (scope === EVIDENCE_SCOPE && fingerprintVersion === FINGERPRINT_VERSION
      && (kind === 'review' || testPolicy === undefined)) return scope;
  if (kind === 'review') {
    return scope === CHANGE_EVIDENCE_SCOPE && fingerprintVersion === CHANGE_REVIEW_FINGERPRINT_VERSION
      && ScopeDigestSchema.safeParse(value.scopeDigest).success ? scope : 'unsupported';
  }
  const policy = TestPolicySchema.safeParse(testPolicy);
  if (!policy.success) return 'unsupported';
  if (policy.data.version === 1) {
    return scope === TEST_EVIDENCE_SCOPE && fingerprintVersion === TEST_FINGERPRINT_VERSION ? scope : 'unsupported';
  }
  return scope === CHANGE_EVIDENCE_SCOPE && fingerprintVersion === CHANGE_TEST_FINGERPRINT_VERSION
    && policy.data.scope_digest === value.scopeDigest ? scope : 'unsupported';
}
