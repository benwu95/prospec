import { describe, it, expect, vi, afterEach } from 'vitest';
import { formatVerifyRecordOutput, formatVerifyContextOutput } from '../../../src/cli/formatters/verify-record-output.js';
import type { VerifyRecordResult } from '../../../src/services/verify-record.service.js';

// BEL (0x07) is a C0 control char that picocolors never emits (it only uses ESC
// for color), so asserting "no BEL in output" proves the injected control bytes
// were stripped without being confused by terminal-color escape sequences.
const BEL = String.fromCharCode(0x07);

afterEach(() => {
  vi.restoreAllMocks();
});

function captureStdout(fn: () => void): string {
  const writes: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
    writes.push(String(chunk));
    return true;
  });
  fn();
  return writes.join('');
}

function baseResult(overrides: Partial<VerifyRecordResult> = {}): VerifyRecordResult {
  return {
    delegation: { kind: 'not-ticketed' },
    changeName: 'feat-x',
    grade: 'A',
    result: 'PASS',
    dimensions: [
      { name: 'task-completion', result: 'PASS', adjudicator: 'machine' },
      { name: 'spec-compliance', result: 'PASS', adjudicator: 'judgment' },
    ],
    warnings: [],
    statusAdvanced: true,
    gradeGraduates: true,
    ...overrides,
  };
}

describe('verify-record-output', () => {
  it.each(['S', 'A', 'B', 'C', 'D'] as const)('suggests archive only for a graduating %s result', grade => {
    const gradeGraduates = grade === 'S' || grade === 'A';
    const result = baseResult({ grade, gradeGraduates, statusAdvanced: grade === 'S' });
    const output = captureStdout(() => formatVerifyRecordOutput(result));
    expect(output.includes('prospec archive --pending --dry-run')).toBe(gradeGraduates);
    expect(captureStdout(() => formatVerifyRecordOutput(result, 'quiet'))).toBe('');
  });

  it('separates sanitized advisories from warnings and honors quiet', () => {
    const result = baseResult({ warnings: ['P7'], advisories: [`other${BEL}\nmodule`] });
    const out = captureStdout(() => formatVerifyRecordOutput(result));
    expect(out).toContain('Warnings (1):\n  - P7');
    expect(out).toContain('Advisories (1, outside the WARN budget):\n  - other module');
    expect(captureStdout(() => formatVerifyRecordOutput(result, 'quiet'))).toBe('');
  });

  it('reports scoped reuse from the original execution on one sanitized line and honors quiet', () => {
    const digest = 'a'.repeat(64);
    const result = baseResult({
      evidenceScope: { configured: 'change', review: 'unsupported', test: 'change-inputs-v1' },
      testReuse: {
        attempt_id: 'original', date: '2026-12-01', command: `no${BEL}de\nsuite.cjs`, exit_code: 0,
        test_policy: { version: 2, scope_digest: digest }, reason: 'unchanged\tinputs',
      },
    });
    const out = captureStdout(() => formatVerifyRecordOutput(result));
    expect(out).toContain('configured=change · review=unsupported · test=change-inputs-v1');
    expect(out).toContain(`attempt original · 2026-12-01 · node suite.cjs · exit 0 · change-inputs-v1 ${digest} — unchanged inputs`);
    expect(out).not.toContain('excluded');
    expect(captureStdout(() => formatVerifyRecordOutput(result, 'quiet'))).toBe('');
  });

  it('prints both ledgers, the grade, and the status effect', () => {
    const out = captureStdout(() => formatVerifyRecordOutput(baseResult(), 'normal'));
    expect(out).toContain('Machine ledger:  task-completion=PASS');
    expect(out).toContain('Judgment ledger: spec-compliance=PASS');
    expect(out).toContain('Quality Grade: A (result: PASS)');
    expect(out).toContain('feat-x: status → verified');
  });

  it('prints the unchanged-status line when the grade does not graduate', () => {
    const out = captureStdout(() =>
      formatVerifyRecordOutput(
        baseResult({ grade: 'B', statusAdvanced: false, gradeGraduates: false }),
        'normal',
      ),
    );
    expect(out).toContain('feat-x: status unchanged (only S/A graduate)');
  });

  it('prints nothing in quiet mode', () => {
    const out = captureStdout(() => formatVerifyRecordOutput(baseResult(), 'quiet'));
    expect(out).toBe('');
  });

  it('strips control characters from change name, dimension names, warnings, and exclusions', () => {
    const out = captureStdout(() =>
      formatVerifyRecordOutput(
        baseResult({
          changeName: `evil${BEL}change`,
          dimensions: [
            { name: `mach${BEL}dim`, result: 'PASS', adjudicator: 'machine' },
            { name: `judg${BEL}dim`, result: 'WARN', adjudicator: 'judgment' },
          ],
          warnings: [`warn${BEL}text`],
        }),
        'normal',
      ),
    );
    expect(out.includes(BEL)).toBe(false);
    expect(out).toContain('evilchange');
    expect(out).toContain('machdim=PASS');
    expect(out).toContain('judgdim=WARN');
    expect(out).toContain('warntext');
  });

  it('prints the self-verification cap with its dimensions and remedy', () => {
    const out = captureStdout(() =>
      formatVerifyRecordOutput(
        baseResult({
          grade: 'A',
          selfVerifiedCap: {
            dimensions: ['delta-spec-compliance'],
            remedy: 'Re-grade in fresh context, then re-run `prospec verify record`.',
          },
        }),
        'normal',
      ),
    );
    expect(out).toContain('Grade capped below S');
    expect(out).toContain('delta-spec-compliance');
    expect(out).toContain('Re-grade in fresh context');
  });

  it('omits the cap line when there is no self-verification, and sanitizes it when present', () => {
    expect(captureStdout(() => formatVerifyRecordOutput(baseResult(), 'normal'))).not.toContain(
      'Grade capped below S',
    );
    const out = captureStdout(() =>
      formatVerifyRecordOutput(
        baseResult({ selfVerifiedCap: { dimensions: [`d${BEL}im`], remedy: `fix${BEL}it` } }),
        'normal',
      ),
    );
    expect(out.includes(BEL)).toBe(false);
    expect(out).toContain('dim');
    expect(out).toContain('fixit');
  });
});

describe('status line honesty (already-verified vs grade-too-low)', () => {
  it('reads as success when the grade graduates but status was already verified', () => {
    const out = captureStdout(() =>
      formatVerifyRecordOutput(
        baseResult({ grade: 'A', result: 'PASS', statusAdvanced: false }),
        'normal',
      ),
    );
    expect(out).toContain('already verified');
    expect(out).not.toContain('only S/A graduate');
  });

  it('still says only S/A graduate when the grade does not graduate', () => {
    const out = captureStdout(() =>
      formatVerifyRecordOutput(
        baseResult({ grade: 'B', result: 'WARN', statusAdvanced: false, gradeGraduates: false }),
        'normal',
      ),
    );
    expect(out).toContain('only S/A graduate');
    expect(out).not.toContain('already verified');
  });
  it('names verify.md when the run recorded judgment evidence, and nothing otherwise', () => {
    const withEvidence = captureStdout(() =>
      formatVerifyRecordOutput(
        baseResult({ evidencePath: '.prospec/changes/feat-x/verify.md' }),
        'normal',
      ),
    );
    expect(withEvidence).toContain('Judgment evidence: .prospec/changes/feat-x/verify.md');
    expect(captureStdout(() => formatVerifyRecordOutput(baseResult(), 'normal'))).not.toContain(
      'Judgment evidence:',
    );
  });

  it('prints requirements coverage when coverageSummary is present, and sanitizes it', () => {
    const out = captureStdout(() =>
      formatVerifyRecordOutput(
        baseResult({ coverageSummary: `18${BEL}/18` }),
        'normal',
      ),
    );
    expect(out.includes(BEL)).toBe(false);
    expect(out).toContain('Requirements coverage: 18/18');
  });

  it('omits requirements coverage line when coverageSummary is absent', () => {
    const out = captureStdout(() =>
      formatVerifyRecordOutput(
        baseResult({ coverageSummary: undefined }),
        'normal',
      ),
    );
    expect(out).not.toContain('Requirements coverage:');
  });
});

describe('formatVerifyContextOutput', () => {
  it('prints verification context prepared, context file path, and context ID', () => {
    const out = captureStdout(() =>
      formatVerifyContextOutput(
        {
          changeName: 'feat-x',
          contextPath: '.prospec/changes/feat-x/verify-context.json',
          contextId: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        },
        'normal',
      ),
    );
    expect(out).toContain('Verification context prepared for feat-x');
    expect(out).toContain('Context file: .prospec/changes/feat-x/verify-context.json');
    expect(out).toContain('Context ID:   0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
  });

  it('prints nothing in quiet mode', () => {
    const out = captureStdout(() =>
      formatVerifyContextOutput(
        {
          changeName: 'feat-x',
          contextPath: '.prospec/changes/feat-x/verify-context.json',
          contextId: 'abcdef',
        },
        'quiet',
      ),
    );
    expect(out).toBe('');
  });

  it('strips terminal control characters from all fields', () => {
    const out = captureStdout(() =>
      formatVerifyContextOutput(
        {
          changeName: `feat${BEL}x`,
          contextPath: `path${BEL}to/file`,
          contextId: `id${BEL}123`,
        },
        'normal',
      ),
    );
    expect(out.includes(BEL)).toBe(false);
    expect(out).toContain('featx');
    expect(out).toContain('pathto/file');
    expect(out).toContain('id123');
  });
});

describe('verify-record-output delegation line (REQ-SERVICES-121 / REQ-CLI-057)', () => {
  it('always prints the delegation line', () => {
    const uncovered = captureStdout(() => formatVerifyRecordOutput(baseResult(), 'normal'));
    expect(uncovered).toMatch(/Delegation: not covered by delegate mutation detection/);
    const covered = captureStdout(() =>
      formatVerifyRecordOutput(
        baseResult({ delegation: { kind: 'settled', received: ['verify-grader-1-1'], failed: [], accepted: 0, mutated: 0, unconsumed: [] } }),
        'normal',
      ),
    );
    expect(covered).toContain('Delegation: 1 received (ticket policy passed at receipt) — verify-grader-1-1');
  });

  it('keeps every settlement count on the one delegation line (T-16 pin)', () => {
    const out = captureStdout(() =>
      formatVerifyRecordOutput(
        baseResult({ delegation: { kind: 'settled', received: ['verify-grader-1-1'], failed: ['verify-grader-design-1-1'], accepted: 1, mutated: 1, unconsumed: ['verify-grader-1-1'] } }),
        'normal',
      ),
    );
    const lines = out.split('\n').filter((l) => /Delegation|attempt\(s\)|consumed/.test(l));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('1 received (ticket policy passed at receipt), 1 failed — verify-grader-1-1; 1 attempt(s) refused as mutated; 1 attempt(s) ended by a human accepting the current repository state');
    expect(lines[0]).toContain('could not mark as consumed: verify-grader-1-1');
  });
});

it('reports an old replay honestly and keeps consumed override reasons visible after PASS', () => {
  const out = captureStdout(() => formatVerifyRecordOutput(baseResult({ replay: true, statusAdvanced: false, escalationHistory: {
    events: [], pending: null, completeness: 'legacy-partial',
    grants: [{ event_id: 'e1', station: 'prospec-verify', grant_id: 'g1', reason: `inspected${BEL} scope`, consumed_by: 'attempt-1' }],
  } })));
  expect(out).toContain('Accepted replay');
  expect(out).toContain('inspected scope');
  expect(out).toContain('event=e1');
  expect(out).toContain('consumed by attempt-1');
  expect(out).not.toContain(BEL);
});

it('prints the original certified test reuse and keeps quiet output empty', () => {
  const testReuse = { attempt_id: 'original', date: '2026-10-13', command: 'node suite.cjs', exit_code: 0 as const,
    test_policy: { version: 1 as const, excluded_path: 'prospec/ai-knowledge' }, reason: 'compatible test inputs' };
  const result = baseResult({ testReuse });
  const out = captureStdout(() => formatVerifyRecordOutput(result));
  for (const field of ['original', '2026-10-13', 'node suite.cjs', 'exit 0', 'prospec/ai-knowledge']) expect(out).toContain(field);
  expect(captureStdout(() => formatVerifyRecordOutput(result, 'quiet'))).toBe('');
});
