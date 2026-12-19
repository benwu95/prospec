import { describe, it, expect } from 'vitest';
import { HUMAN_HALT_CODES, WORKFLOW_REASON_CODES } from '../../src/types/status.js';
import { EscalationReportSchema } from '../../src/types/cascade.js';
import { validateConfig } from '../../src/lib/config.js';

describe('frozen registries append-only (T16, REQ-TYPES-070, REQ-TYPES-086, REQ-TYPES-101)', () => {
  it('WORKFLOW_REASON_CODES contains ESCALATE_TO_HUMAN and preserves the order of its surviving codes', () => {
    // The reason codes are consumed by automations — matched by value, never
    // reordered or renamed. DESIGN_REQUIRED left with the design route (#456),
    // a declared breaking change; every surviving code keeps its value and order.
    const expectedRoutingCodes = [
      'LIFECYCLE_NEXT',
      'QUICK_SKIPS_PLAN',
      'PROMOTION_INCOMPLETE',
      'PLAN_VERIFIER_FAILED',
      'TASKS_VERIFIER_FAILED',
      'REVIEW_PENDING',
      'VERIFY_PENDING',
      'VERIFY_GRADE_BELOW_BAR',
      'KNOWLEDGE_UNSYNCED',
      'TERMINAL',
      'ESCALATE_TO_HUMAN',
      'AWAITING_HUMAN_PLAN_SIGNOFF',
      'PLAN_VERIFIER_PENDING',
      'KNOWLEDGE_INPUT_INVALID',
      'TASKS_VERIFIER_PENDING',
      'AWAITING_HUMAN_VERIFIER_DECISION',
    ];

    const expectedGateCodes = [
      'CHECK_UNPROVABLE',
      'TASKS_INCOMPLETE',
      'METADATA_INCOMPLETE',
      'REVIEW_STALE',
      'TESTS_STALE',
      'DELTA_SPEC_STALE',
    ];

    expect([...WORKFLOW_REASON_CODES]).toEqual([...expectedRoutingCodes, ...expectedGateCodes, 'PREMISE_INCOMPLETE']);
    expect(WORKFLOW_REASON_CODES).toContain('ESCALATE_TO_HUMAN');
    // Ensure no duplicates
    expect(new Set(WORKFLOW_REASON_CODES).size).toBe(WORKFLOW_REASON_CODES.length);
  });

  it('EscalationReportSchema.type contains station_retry_limit_exceeded (append-only)', () => {
    const validStationRetry = EscalationReportSchema.safeParse({
      type: 'station_retry_limit_exceeded',
      message: 'the prospec-plan verifier has failed 3 consecutive times',
      tradeoffOptions: ['fix verifier flaws'],
    });
    expect(validStationRetry.success).toBe(true);

    const validPersistentTest = EscalationReportSchema.safeParse({
      type: 'persistent_test_failure',
      message: 'test failure loop',
      diagnostics: { count: 3, threshold: 3, attemptIds: ['a', 'b', 'c'] },
      tradeoffOptions: ['ESCALATE_TO_HUMAN'],
    });
    expect(validPersistentTest.success).toBe(true);

    const invalidType = EscalationReportSchema.safeParse({
      type: 'unknown_failure_type',
      message: 'test',
    });
    expect(invalidType.success).toBe(false);
  });

  it('ProspecConfigSchema parses legacy .prospec.yaml without workflow section', () => {
    const legacyYaml = `
project:
  name: legacy-project
tech_stack:
  language: typescript
agents:
  - claude
`;
    const parsed = validateConfig(legacyYaml);
    expect(parsed.project.name).toBe('legacy-project');
    expect(parsed.workflow).toBeUndefined();
  });

  it('ProspecConfigSchema parses config with empty or configured workflow section', () => {
    const emptyWorkflowYaml = `
project:
  name: test-proj
workflow: {}
`;
    const parsedEmpty = validateConfig(emptyWorkflowYaml);
    expect(parsedEmpty.workflow).toEqual({});

    const configuredWorkflowYaml = `
project:
  name: test-proj
workflow:
  max_station_retries: 5
`;
    const parsedConfigured = validateConfig(configuredWorkflowYaml);
    expect(parsedConfigured.workflow?.max_station_retries).toBe(5);
  });

  it('HUMAN_HALT_CODES names exactly the human stop codes, all routing members (REQ-TYPES-106)', () => {
    expect([...HUMAN_HALT_CODES]).toEqual(['ESCALATE_TO_HUMAN', 'AWAITING_HUMAN_PLAN_SIGNOFF', 'KNOWLEDGE_INPUT_INVALID', 'AWAITING_HUMAN_VERIFIER_DECISION']);
    for (const code of HUMAN_HALT_CODES) {
      expect(WORKFLOW_REASON_CODES.indexOf(code)).toBeLessThan(WORKFLOW_REASON_CODES.indexOf('CHECK_UNPROVABLE'));
    }
  });
});
