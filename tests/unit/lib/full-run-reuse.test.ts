import { describe, expect, it } from 'vitest';
import { evaluateChangeTestEvidence, evaluateTestProvenance } from '../../../src/lib/drift-checker.js';
import {
  FULL_RUN_REUSE_POLICY,
  TEST_EVIDENCE_SCOPE,
  TEST_FINGERPRINT_VERSION,
  TestEvidenceReuseSchema,
} from '../../../src/types/change.js';
import { ProspecConfigSchema } from '../../../src/types/config.js';
import { DriftReportSchema } from '../../../src/types/drift-report.js';
import {
  DEFAULT_TEST_EVIDENCE_POLICY,
  REVIEW_MERGE_TEST_EVIDENCE_POLICY,
  type TestEvidenceFacts,
} from '../../../src/types/station.js';
import { formatTestEvidenceReuse, formatTestGateWarning } from '../../../src/cli/formatters/test-gate-output.js';

// REQ-LIB-119 / REQ-TYPES-121 / REQ-CLI-068: a passing gate attaches the full-run
// reuse payload only when the facts carry full-run reuse, only for a full run, only
// with the same command — and every other decision is the decision without that fact.
const passed = { id: 'a1', outcome: 'passed', command: 'pnpm test', exitCode: 0, beforeDigest: 'CUR', afterDigest: 'CUR', date: '2026-12-18' };
const facts = (over: Partial<TestEvidenceFacts> = {}): TestEvidenceFacts => ({
  changeName: 'c1',
  scale: 'standard',
  backfillDraftPresent: false,
  commandUnavailableReason: null,
  currentDigest: 'CUR',
  currentCommand: 'pnpm test',
  recordedDigest: 'CUR',
  recordedExitCode: 0,
  recordedCommand: 'pnpm test',
  recordedAttemptId: 'a1',
  recordedDate: '2026-12-18',
  versionSupported: true,
  latestAttempt: passed,
  fullRunReuse: true,
  ...over,
});
const without = (f: TestEvidenceFacts): TestEvidenceFacts => {
  const rest = { ...f };
  delete rest.fullRunReuse;
  return rest;
};

describe('full-run reuse (REQ-LIB-119)', () => {
  it('attaches the full-run payload naming the original run when the reuse fact, tier, date and command all hold', () => {
    const decision = evaluateChangeTestEvidence(facts());
    expect(decision).toEqual({
      verdict: 'pass',
      attemptId: 'a1',
      reuse: {
        attempt_id: 'a1',
        date: '2026-12-18',
        command: 'pnpm test',
        exit_code: 0,
        test_policy: { version: 1, reuse: 'full-run' },
        reason: expect.stringMatching(/certified full run of this change .*Knowledge included.* same command/),
      },
    });
    expect(TestEvidenceReuseSchema.safeParse(decision.verdict === 'pass' && decision.reuse).success).toBe(true);
  });

  it('without the reuse fact every decision is the decision before the key existed', () => {
    expect(evaluateChangeTestEvidence(without(facts()))).toEqual({ verdict: 'pass', attemptId: 'a1' });
  });

  it.each<[string, Partial<TestEvidenceFacts>]>([
    ['a different current command', { currentCommand: 'pnpm test:ci' }],
    ['a different attempt command', { latestAttempt: { ...passed, command: 'pnpm test:ci' } }],
    ['a provenance date that is not the attempt date', { recordedDate: '2026-12-17' }],
    ['no resolvable command', { currentCommand: null }],
  ])('passes without a payload for %s', (_n, over) => {
    expect(evaluateChangeTestEvidence(facts(over))).toEqual({ verdict: 'pass', attemptId: 'a1' });
  });

  it('never offers a scoped record as reuse, even where review merge certifies it fresh', () => {
    const scoped = facts({ recordedTier: 'scoped', latestAttempt: { ...passed, tier: 'scoped' } });
    expect(evaluateChangeTestEvidence(scoped, REVIEW_MERGE_TEST_EVIDENCE_POLICY)).toEqual({ verdict: 'pass', attemptId: 'a1' });
    expect(evaluateChangeTestEvidence(scoped, DEFAULT_TEST_EVIDENCE_POLICY).verdict).toBe('refuse');
  });

  it('keeps the Knowledge-exclusion payload for a full run and withholds it from a scoped one', () => {
    const identity = { fingerprintVersion: TEST_FINGERPRINT_VERSION, scope: TEST_EVIDENCE_SCOPE, testPolicy: { version: 1, excluded_path: 'prospec/ai-knowledge' } };
    const projected = without(facts({ currentIdentity: identity, recordedIdentity: identity, latestAttempt: { ...passed, identity } }));
    const full = evaluateChangeTestEvidence(projected);
    expect(full.verdict === 'pass' && full.reuse?.test_policy).toEqual({ version: 1, excluded_path: 'prospec/ai-knowledge' });
    const scoped = { ...projected, recordedTier: 'scoped' as const, latestAttempt: { ...passed, identity, tier: 'scoped' as const } };
    expect(evaluateChangeTestEvidence(scoped, REVIEW_MERGE_TEST_EVIDENCE_POLICY)).toEqual({ verdict: 'pass', attemptId: 'a1' });
  });

  it.each<[string, Partial<TestEvidenceFacts>]>([
    ['stale inputs', { currentDigest: 'NEW' }],
    ['a newer failed attempt', { latestAttempt: { ...passed, id: 'a2', outcome: 'failed', exitCode: 1 } }],
    ['a running attempt', { latestAttempt: { ...passed, id: 'a2', outcome: 'running', exitCode: undefined } }],
    ['an uncertified attempt (unlinked id)', { latestAttempt: { ...passed, id: 'a2' } }],
    ['a durable failure', { recordedExitCode: 1 }],
  ])('refuses %s exactly as without the reuse fact — no older PASS is revived', (_n, over) => {
    const decision = evaluateChangeTestEvidence(facts(over));
    expect(decision.verdict).toBe('refuse');
    expect(decision).toEqual(evaluateChangeTestEvidence(without(facts(over))));
  });

  it('the drift evaluator carries the flag through and reports the payload under test_evidence', () => {
    const source = {
      available: true, command_unavailable_reason: null, current_digest: 'CUR', current_command: 'pnpm test',
      working_tree_clean: true, full_run_reuse: true as const,
      changes: [{
        name: 'c1', source_path: '.prospec/changes/c1/metadata.yaml', status: 'implemented', scale: 'standard', backfill_draft_present: false,
        recorded_digest: 'CUR', recorded_exit_code: 0, recorded_command: 'pnpm test', recorded_attempt_id: 'a1', recorded_date: '2026-12-18',
        version_supported: true, attempt_id: 'a1', attempt_outcome: 'passed', attempt_exit_code: 0,
        attempt_before_digest: 'CUR', attempt_after_digest: 'CUR', attempt_command: 'pnpm test', attempt_date: '2026-12-18',
      }],
    };
    const outcome = evaluateTestProvenance(source as never);
    expect(outcome.testEvidence?.c1?.test_policy).toEqual(FULL_RUN_REUSE_POLICY);
    const plain: Record<string, unknown> = { ...source };
    delete plain.full_run_reuse;
    expect(evaluateTestProvenance(plain as never).testEvidence?.c1).toBeUndefined();
  });
});

describe('full-run reuse types and output (REQ-TYPES-121, REQ-CLI-068)', () => {
  it('accepts an optional boolean reuse_full_run and refuses any other type', () => {
    expect(ProspecConfigSchema.safeParse({ project: { name: 't' }, test_evidence: { reuse_full_run: true } }).success).toBe(true);
    expect(ProspecConfigSchema.safeParse({ project: { name: 't' } }).success).toBe(true);
    const bad = ProspecConfigSchema.safeParse({ project: { name: 't' }, test_evidence: { reuse_full_run: 'yes' } });
    expect(bad.success).toBe(false);
    expect(JSON.stringify(bad.error?.issues)).toContain('reuse_full_run');
  });

  it('the report schema accepts both policy shapes and refuses any other', () => {
    const base = { attempt_id: 'a1', date: 'd', command: 'c', exit_code: 0, reason: 'r' };
    expect(TestEvidenceReuseSchema.safeParse({ ...base, test_policy: { version: 1, reuse: 'full-run' } }).success).toBe(true);
    expect(TestEvidenceReuseSchema.safeParse({ ...base, test_policy: { version: 1, excluded_path: 'k' } }).success).toBe(true);
    expect(TestEvidenceReuseSchema.safeParse({ ...base, test_policy: { version: 1, reuse: 'scoped' } }).success).toBe(false);
    expect(TestEvidenceReuseSchema.safeParse({ ...base, test_policy: { version: 1, reuse: 'full-run', extra: 1 } }).success).toBe(false);
    expect(DriftReportSchema.shape.test_evidence).toBeDefined();
  });

  it('names the policy in the reuse line, sanitized to one line', () => {
    const reuse = { attempt_id: 'a1', date: '2026-12-18', command: 'pnpm test', exit_code: 0 as const, test_policy: FULL_RUN_REUSE_POLICY, reason: 'r\nforged' };
    const line = formatTestEvidenceReuse(reuse);
    expect(line).toContain('full run (Knowledge included)');
    expect(line).not.toContain('excluded');
    expect(line).not.toContain('\n');
    expect(formatTestGateWarning({ verdict: 'pass', warningRecorded: false, reuse })).toBe(line);
    expect(formatTestEvidenceReuse({ ...reuse, test_policy: { version: 1, excluded_path: 'prospec/ai-knowledge' } })).toContain('excluded prospec/ai-knowledge');
  });
});
