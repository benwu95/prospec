import { describe, expect, it } from 'vitest';
import { isDraftableFinding } from '../../../src/lib/draftable-findings.js';
import type { DriftFinding } from '../../../src/types/drift-report.js';

const finding: DriftFinding = {
  check: 'knowledge-size',
  severity: 'fail',
  source_path: '.prospec.yaml',
  detail: 'A shallow clone or a mistyped base can fail this check.',
};

describe('ratchet finding draftability', () => {
  it.each([
    ['history', false],
    ['environment', false],
    ['config', true],
    ['ref', true],
  ] as const)('classifies %s from the structured cause', (cause, draftable) => {
    const classified = { ...finding, ratchet_unresolvable: { cause } };
    expect(isDraftableFinding(classified)).toBe(draftable);
  });

  it('uses the existing rules when an older report has no structured cause', () => {
    expect(isDraftableFinding(finding)).toBe(true);
  });
});
