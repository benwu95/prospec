import { expect, it } from 'vitest';
import { describeEvidenceScope } from '../../../src/lib/evidence-scope.js';
import { evidenceScopeLabel } from '../../../src/types/evidence-scope.js';

it('reports only observed records and exemptions under change scope', () => {
  const metadata = {
    review_provenance: { scope: 'future' },
    test_attempt: { outcome: 'passed', scope: 'change-inputs-v1' },
  };
  expect(describeEvidenceScope(undefined, metadata)).toBeUndefined();
  expect(describeEvidenceScope('repository', metadata)).toBeUndefined();
  const report = describeEvidenceScope('change', metadata, { provenBackfill: true, testExemption: 'no-command' });
  expect(report).toEqual({ configured: 'change', review: 'unsupported', test: 'missing',
    review_exemption: 'proven-backfill', test_exemption: 'no-command' });
  expect(evidenceScopeLabel(report!)).toBe(
    'configured=change · review=unsupported · test=missing · review exemption=proven-backfill · test exemption=no-command',
  );
});
