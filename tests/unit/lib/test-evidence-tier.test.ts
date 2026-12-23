import { describe, expect, it } from 'vitest';
import { evaluateChangeTestEvidence, evaluateTestProvenance } from '../../../src/lib/drift-checker.js';
import { readRecordedTier, readTestEvidenceRecord, selectionTier } from '../../../src/lib/drift-sources.js';
import { resolveScopedTestCommand, resolveTierTestCommand } from '../../../src/lib/config.js';
import {
  NewTestAttemptSchema,
  NewTestProvenanceSchema,
  TEST_EVIDENCE_SCOPE,
  TEST_FINGERPRINT_VERSION,
  TestAttemptSchema,
  TestProvenanceSchema,
} from '../../../src/types/change.js';
import { ProspecConfigSchema } from '../../../src/types/config.js';
import {
  DEFAULT_TEST_EVIDENCE_POLICY,
  REVIEW_MERGE_TEST_EVIDENCE_POLICY,
  type TestEvidenceFacts,
} from '../../../src/types/station.js';

// REQ-LIB-118 / REQ-TYPES-120 / REQ-LIB-080: which entrance accepts which tier,
// and where the tier branch sits among the existing refusals and exemptions.
const passed = { id: 'a1', outcome: 'passed', command: 'pnpm test', exitCode: 0, beforeDigest: 'CUR', afterDigest: 'CUR' };
const facts = (over: Partial<TestEvidenceFacts> = {}): TestEvidenceFacts => ({
  changeName: 'c1',
  scale: 'standard',
  backfillDraftPresent: false,
  commandUnavailableReason: null,
  currentDigest: 'CUR',
  recordedDigest: 'CUR',
  recordedExitCode: 0,
  recordedCommand: 'pnpm test',
  recordedAttemptId: 'a1',
  versionSupported: true,
  latestAttempt: passed,
  ...over,
});
const scoped = (over: Partial<TestEvidenceFacts> = {}): TestEvidenceFacts =>
  facts({ recordedTier: 'scoped', latestAttempt: { ...passed, tier: 'scoped' }, ...over });

describe('evaluateChangeTestEvidence — tier policy (REQ-LIB-118)', () => {
  it('defaults to full-only: a green current scoped record is insufficient and asks for a full run', () => {
    const decision = evaluateChangeTestEvidence(scoped());
    expect(decision).toMatchObject({ verdict: 'refuse', knownFailure: false });
    expect(decision.verdict === 'refuse' && decision.reason).toMatch(/scoped test run .* requires a full run .*--record-tests --change c1/);
    expect(evaluateChangeTestEvidence(scoped(), DEFAULT_TEST_EVIDENCE_POLICY).verdict).toBe('refuse');
  });

  it('review merge certifies a green current scoped record', () => {
    expect(evaluateChangeTestEvidence(scoped(), REVIEW_MERGE_TEST_EVIDENCE_POLICY)).toEqual({ verdict: 'pass', attemptId: 'a1' });
  });

  it('full evidence passes every policy unchanged — no tier field appears', () => {
    for (const policy of [DEFAULT_TEST_EVIDENCE_POLICY, REVIEW_MERGE_TEST_EVIDENCE_POLICY]) {
      expect(evaluateChangeTestEvidence(facts(), policy)).toEqual({ verdict: 'pass', attemptId: 'a1' });
    }
  });

  it('either recorded tier outside the accepted set is enough to refuse', () => {
    expect(evaluateChangeTestEvidence(facts({ recordedTier: 'scoped' })).verdict).toBe('refuse');
    expect(evaluateChangeTestEvidence(facts({ latestAttempt: { ...passed, tier: 'scoped' } })).verdict).toBe('refuse');
  });

  it('a known failure outranks the tier, for every policy (revert-red: tier branch before the failure checks)', () => {
    const red = scoped({ recordedExitCode: 1, latestAttempt: { ...passed, tier: 'scoped', outcome: 'failed', exitCode: 1 } });
    for (const policy of [DEFAULT_TEST_EVIDENCE_POLICY, REVIEW_MERGE_TEST_EVIDENCE_POLICY]) {
      const decision = evaluateChangeTestEvidence(red, policy);
      expect(decision).toMatchObject({ verdict: 'refuse', knownFailure: true });
      expect(decision.verdict === 'refuse' && decision.reason).toMatch(/failing test run/);
    }
  });

  it('a scoped attempt that could not spawn never exempts a full-only entrance', () => {
    const unavailable = scoped({ latestAttempt: { id: 'a2', outcome: 'unavailable', tier: 'scoped', beforeDigest: 'CUR', reason: 'spawn ENOENT' } });
    const full = evaluateChangeTestEvidence(unavailable);
    expect(full).toMatchObject({ verdict: 'refuse' });
    expect(full.verdict === 'refuse' && full.reason).toMatch(/requires a full run/);
    // An unspawnable scoped command is no fact about the full one: no ungradeable marker,
    // so drift's test-provenance FAILs on the tier rather than skipping (review R1-2).
    expect(Object.hasOwn(full, 'attemptUnavailable')).toBe(false);
    const drift = evaluateTestProvenance({ available: true, command_unavailable_reason: null, current_digest: 'CUR', working_tree_clean: true,
      changes: [{ name: 'c1', source_path: 'x', status: 'implemented', scale: 'standard', backfill_draft_present: false, recorded_digest: 'CUR',
        recorded_exit_code: 0, recorded_command: 's', recorded_attempt_id: 'a1', version_supported: true, recorded_tier: 'scoped',
        attempt_id: 'a2', attempt_outcome: 'unavailable', attempt_tier: 'scoped', attempt_before_digest: 'CUR' }] });
    expect(drift.result.status).toBe('fail');
    // A FULL attempt that could not spawn keeps the marker even when the provenance is scoped.
    const fullUnavailable = scoped({ latestAttempt: { id: 'a2', outcome: 'unavailable', beforeDigest: 'CUR', reason: 'spawn ENOENT' } });
    expect(evaluateChangeTestEvidence(fullUnavailable)).toMatchObject({ verdict: 'refuse', attemptUnavailable: true });
    // Review merge accepts the tier, so the existing unavailable-attempt exemption applies there.
    expect(evaluateChangeTestEvidence(unavailable, REVIEW_MERGE_TEST_EVIDENCE_POLICY)).toMatchObject({ verdict: 'exempt', exemption: 'no-command' });
  });

  it('the machine-wide no-command exemption still precedes the tier', () => {
    const decision = evaluateChangeTestEvidence(scoped({ commandUnavailableReason: 'test command unavailable: none' }));
    expect(decision).toMatchObject({ verdict: 'exempt', exemption: 'no-command' });
  });

  it('a proven backfill keeps its exemption for a scoped record', () => {
    const decision = evaluateChangeTestEvidence(scoped({ scale: 'backfill', backfillDraftPresent: true }));
    expect(decision).toMatchObject({ verdict: 'exempt', exemption: 'proven-backfill' });
    expect(decision.verdict === 'exempt' && decision.reason).toMatch(/requires a full run/);
  });

  it('an unrecognized tier is accepted by no policy and names itself', () => {
    const odd = facts({ recordedTier: 'unrecognized', latestAttempt: { ...passed, tier: 'unrecognized' } });
    for (const policy of [DEFAULT_TEST_EVIDENCE_POLICY, REVIEW_MERGE_TEST_EVIDENCE_POLICY]) {
      const decision = evaluateChangeTestEvidence(odd, policy);
      expect(decision.verdict).toBe('refuse');
      expect(decision.verdict === 'refuse' && decision.reason).toMatch(/unrecognized test evidence tier/);
    }
  });

  it('a Knowledge-exclusion project gets the tier reason, not an identity mismatch (tier precedes identity)', () => {
    const policy = { version: 1, excluded_path: 'prospec/ai-knowledge' };
    const identity = { fingerprintVersion: TEST_FINGERPRINT_VERSION, scope: TEST_EVIDENCE_SCOPE, testPolicy: policy };
    const decision = evaluateChangeTestEvidence(scoped({
      currentIdentity: identity, recordedIdentity: identity, currentCommand: 'pnpm test', recordedCommand: 'pnpm vitest run --changed',
      recordedDate: '2026-12-18', latestAttempt: { ...passed, tier: 'scoped', identity, date: '2026-12-18', command: 'pnpm vitest run --changed' },
    }));
    expect(decision.verdict === 'refuse' && decision.reason).toMatch(/requires a full run/);
  });

  it('a later full run replacing a scoped record certifies for every policy', () => {
    for (const policy of [DEFAULT_TEST_EVIDENCE_POLICY, REVIEW_MERGE_TEST_EVIDENCE_POLICY]) {
      expect(evaluateChangeTestEvidence(facts({ latestAttempt: { ...passed, id: 'a3' }, recordedAttemptId: 'a3' }), policy).verdict).toBe('pass');
    }
  });
});

describe('tier mapping (REQ-TYPES-120)', () => {
  it('reads absent as full, scoped as scoped and anything else as unrecognized', () => {
    expect(readRecordedTier(undefined)).toBeUndefined();
    expect(readRecordedTier({})).toBeUndefined();
    expect(readRecordedTier({ tier: 'scoped' })).toBe('scoped');
    for (const value of ['full', 'SCOPED', 1, null]) expect(readRecordedTier({ tier: value })).toBe('unrecognized');
  });

  it('legacy metadata without tier maps to full evidence with no tier keys', () => {
    const record = readTestEvidenceRecord({
      test_provenance: { command: 'pnpm test', exit_code: 0, digest: 'D', date: '2026-01-01', attempt_id: 'a1' },
      test_attempt: { id: 'a1', outcome: 'passed', exit_code: 0, before_digest: 'D', after_digest: 'D' },
    });
    expect('recordedTier' in record).toBe(false);
    expect(record.latestAttempt && 'tier' in record.latestAttempt).toBe(false);
    expect(selectionTier(record)).toBeUndefined();
  });

  it('selects by the latest attempt, falling back to the record when there is no attempt', () => {
    const both = readTestEvidenceRecord({ test_provenance: { tier: 'scoped' }, test_attempt: { id: 'x', outcome: 'running' } });
    expect(selectionTier(both)).toBeUndefined();
    expect(selectionTier(readTestEvidenceRecord({ test_provenance: { tier: 'scoped' } }))).toBe('scoped');
  });

  it('write schemas accept only scoped; read schemas keep a hand-edited value readable', () => {
    expect(NewTestAttemptSchema.safeParse({ id: 'a', outcome: 'running', tier: 'scoped' }).success).toBe(true);
    expect(NewTestAttemptSchema.safeParse({ id: 'a', outcome: 'running', tier: 'full' }).success).toBe(false);
    const prov = { command: 'c', exit_code: 0, digest: 'd', date: '2026-01-01' };
    expect(NewTestProvenanceSchema.safeParse({ ...prov, tier: 'scoped' }).success).toBe(true);
    expect(NewTestProvenanceSchema.safeParse({ ...prov, tier: 'other' }).success).toBe(false);
    expect(TestAttemptSchema.safeParse({ id: 'a', outcome: 'passed', tier: 'other' }).success).toBe(true);
    expect(TestProvenanceSchema.safeParse({ ...prov, tier: 42 }).success).toBe(true);
  });
});

describe('scoped command configuration (REQ-TYPES-120, REQ-LIB-118)', () => {
  const config = (test_evidence?: Record<string, unknown>) => ProspecConfigSchema.parse({ project: { name: 't' }, ...(test_evidence ? { test_evidence } : {}) });

  it('is optional and validates as before when omitted', () => {
    expect(resolveScopedTestCommand(config())).toBeNull();
    expect(resolveScopedTestCommand(config({ exclude_knowledge: true }))).toBeNull();
  });

  it('refuses an empty string, naming the key', () => {
    const parsed = ProspecConfigSchema.safeParse({ project: { name: 't' }, test_evidence: { scoped_command: '  ' } });
    expect(parsed.success).toBe(false);
    expect(JSON.stringify(parsed.error?.issues)).toMatch(/scoped_command/);
  });

  it('resolves the scoped command for the scoped tier and falls back to the full command once the key is gone', () => {
    const withKey = ProspecConfigSchema.parse({ project: { name: 't' }, tech_stack: { test_command: 'pnpm test' }, test_evidence: { scoped_command: 'pnpm vitest run --changed' } });
    const without = ProspecConfigSchema.parse({ project: { name: 't' }, tech_stack: { test_command: 'pnpm test' } });
    expect(resolveTierTestCommand(withKey, '/nonexistent', 'scoped')).toBe('pnpm vitest run --changed');
    expect(resolveTierTestCommand(withKey, '/nonexistent', 'full')).toBe('pnpm test');
    expect(resolveTierTestCommand(without, '/nonexistent', 'scoped')).toBe('pnpm test');
  });
});

describe('drift test-provenance accepts only full evidence (REQ-LIB-118)', () => {
  const change = (over: Record<string, unknown> = {}) => ({
    name: 'c1', source_path: '.prospec/changes/c1/metadata.yaml', status: 'implemented', scale: 'standard',
    recorded_digest: 'CUR', recorded_exit_code: 0, recorded_command: 'pnpm vitest run --changed', recorded_attempt_id: 'a1',
    version_supported: true, attempt_id: 'a1', attempt_outcome: 'passed', attempt_exit_code: 0,
    attempt_before_digest: 'CUR', attempt_after_digest: 'CUR', attempt_command: 'pnpm vitest run --changed',
    backfill_draft_present: false, ...over,
  });
  const source = (c: ReturnType<typeof change>) => ({
    available: true as const, command_unavailable_reason: null, current_digest: 'CUR', working_tree_clean: true, changes: [c],
  });

  it('projects the tier and FAILs a current scoped record with the tier reason', () => {
    const outcome = evaluateTestProvenance(source(change({ recorded_tier: 'scoped', attempt_tier: 'scoped' })));
    expect(outcome.result.status).toBe('fail');
    expect(outcome.findings.map((f) => f.detail)).toEqual([expect.stringMatching(/scoped test run .* requires a full run/)]);
  });

  it('passes the same record without a tier (projection carries the field, not the default)', () => {
    expect(evaluateTestProvenance(source(change())).result.status).toBe('pass');
  });
});
