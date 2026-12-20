import { describe, it, expect } from 'vitest';
import { DRIFT_CHECK_IDS, DriftFindingSchema, DriftReportSchema } from '../../../src/types/drift-report.js';

/**
 * The version-controlled ordered baseline of every check id. Growth is
 * additive-only: a new id is appended here in the same position it takes in the
 * registry, so a reorder, a rename and a silent removal each fail — and the
 * count assertion reads this list instead of a hand-maintained literal.
 */
const FROZEN_CHECK_IDS = [
  'req-references',
  'file-paths',
  'import-direction',
  'knowledge-health',
  'task-completion',
  'dangling-prefix',
  'feature-modules',
  'mcp-readme-counts',
  'review-provenance',
  'metadata-completeness',
  'knowledge-size',
  'test-provenance',
  'constitution-severity',
  'artifact-language',
  'spec-counters',
  'delta-spec-provenance',
  'unjustified-budget-override',
  'canonical-doc-drift',
  'delta-spec-landing-fidelity',
  'req-id-uniqueness',
  'language-policy-drift',
  'skill-reference-map',
  'unsupported-module-path',
] as const;
import { DriftReportInvalid } from '../../../src/types/errors.js';

const passingCheck = (id: string) => ({ id, status: 'pass' as const });

const baseReport = {
  version: 1,
  generated_at: '2026-06-12T00:00:00Z',
  structural: {
    checks: DRIFT_CHECK_IDS.map(passingCheck),
    findings: [],
  },
  semantic: { status: 'not-checked' as const },
  summary: { fail_count: 0, warn_count: 0, skipped_count: 0 },
};

it('preserves a confirmed evidence mismatch without requiring it from older reports', () => {
  const finding = { check: 'test-provenance', severity: 'fail', source_path: 'metadata.yaml', detail: 'mismatch' };
  expect(DriftFindingSchema.parse(finding)).toEqual(finding);
  const stale = { ...finding, evidence_stale: true };
  expect(DriftFindingSchema.parse(stale)).toEqual(stale);
});

describe('DriftReportSchema', () => {
  it('accepts a well-formed all-pass report', () => {
    expect(DriftReportSchema.safeParse(baseReport).success).toBe(true);
  });

  it('rejects a semantic layer claiming pass (must stay not-checked)', () => {
    const r = DriftReportSchema.safeParse({
      ...baseReport,
      semantic: { status: 'pass' },
    });
    expect(r.success).toBe(false);
  });

  it('rejects a skipped check without a reason', () => {
    const r = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        checks: [
          ...DRIFT_CHECK_IDS.slice(1).map(passingCheck),
          { id: 'task-completion', status: 'skipped' },
        ],
      },
    });
    expect(r.success).toBe(false);
  });

  it('accepts a skipped check carrying a reason', () => {
    const r = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        checks: [
          ...DRIFT_CHECK_IDS.slice(1).map(passingCheck),
          { id: 'task-completion', status: 'skipped', reason: 'source unavailable: .prospec/changes/ not found' },
        ],
      },
      summary: { fail_count: 0, warn_count: 0, skipped_count: 1 },
    });
    expect(r.success).toBe(true);
  });

  it('requires findings to carry check, severity, source_path and detail', () => {
    const r = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        findings: [{ check: 'req-references', severity: 'fail', detail: 'dangling REQ-X-001' }],
      },
    });
    expect(r.success).toBe(false);

    const ok = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        findings: [
          {
            check: 'req-references',
            severity: 'fail',
            source_path: 'prospec/index.md',
            line: 12,
            detail: 'dangling REQ-X-001',
          },
        ],
      },
      summary: { fail_count: 1, warn_count: 0, skipped_count: 0 },
    });
    expect(ok.success).toBe(true);
  });

  it('rejects a finding with severity pass or skipped (findings are warn/fail only)', () => {
    for (const severity of ['pass', 'skipped']) {
      const r = DriftReportSchema.safeParse({
        ...baseReport,
        structural: {
          ...baseReport.structural,
          findings: [
            { check: 'file-paths', severity, source_path: 'a.md', detail: 'x' },
          ],
        },
      });
      expect(r.success).toBe(false);
    }
  });

  it('locks the frozen knowledge health field contract', () => {
    const r = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        knowledge_health: {
          modules: [
            {
              name: 'lib',
              last_src_commit: '2026-06-11T10:00:00Z',
              last_readme_commit: '2026-06-10T09:00:00Z',
              stale: true,
            },
            { name: 'cli', last_src_commit: '2026-06-01T00:00:00Z', last_readme_commit: null, stale: true },
          ],
          coverage: { documented: 5, total: 6 },
        },
      },
    });
    expect(r.success).toBe(true);

    // additive-only extension: a module carrying the sub-module timestamp parses,
    // and every pre-existing key keeps its name and meaning
    const withSubModule = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        knowledge_health: {
          modules: [
            {
              name: 'templates',
              last_src_commit: '2026-06-11T10:00:00Z',
              last_readme_commit: '2026-06-10T09:00:00Z',
              last_sub_module_commit: '2026-06-12T09:00:00Z',
              stale: false,
            },
          ],
          coverage: { documented: 6, total: 6 },
        },
      },
    });
    expect(withSubModule.success).toBe(true);
    expect(
      withSubModule.success
        ? Object.keys(withSubModule.data.structural.knowledge_health!.modules[0]!)
        : [],
    ).toEqual(['name', 'last_src_commit', 'last_readme_commit', 'last_sub_module_commit', 'stale']);

    // absent, never null-filled: the key carries a real commit or is not there at all,
    // so a consumer never has to distinguish "no sub-module" from "unknown timestamp"
    const nullFilled = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        knowledge_health: {
          modules: [
            {
              name: 'templates',
              last_src_commit: '2026-06-11T10:00:00Z',
              last_readme_commit: '2026-06-10T09:00:00Z',
              last_sub_module_commit: null,
              stale: true,
            },
          ],
          coverage: { documented: 6, total: 6 },
        },
      },
    });
    expect(nullFilled.success).toBe(false);

    const missingCoverage = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        knowledge_health: { modules: [] },
      },
    });
    expect(missingCoverage.success).toBe(false);
  });

  it('carries the additive freshness basis without touching the frozen keys (REQ-TYPES-073)', () => {
    const withFreshness = (freshness: unknown) => DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        knowledge_health: {
          modules: [{
            name: 'lib',
            last_src_commit: null,
            last_readme_commit: '2026-06-10T09:00:00Z',
            stale: false,
            last_verified: '2026-06-10T09:00:00Z',
            freshness,
          }],
          coverage: { documented: 1, total: 1 },
        },
      },
    });
    for (const basis of ['digest-match', 'digest-mismatch', 'no-digest', 'unavailable', 'unverified']) {
      expect(withFreshness({ basis }).success).toBe(true);
    }
    const full = withFreshness({ basis: 'digest-match', recorded_digest: 'source-v1:a', current_digest: 'source-v1:a' });
    expect(full.success).toBe(true);
    expect(full.success ? Object.keys(full.data.structural.knowledge_health!.modules[0]!) : []).toEqual(
      ['name', 'last_src_commit', 'last_readme_commit', 'stale', 'last_verified', 'freshness'],
    );
    expect(withFreshness({ basis: 'unavailable', reason: 'git capture failed' }).success).toBe(true);
    expect(withFreshness({ basis: 'fresh' }).success).toBe(false);
    expect(withFreshness({ basis: 'digest-match', extra: 1 }).success).toBe(false);
  });

  it('exposes exactly the frozen check ids', () => {
    expect([...DRIFT_CHECK_IDS].sort()).toEqual([...FROZEN_CHECK_IDS].sort());
    // The total comes from the version-controlled baseline, never from a literal
    // that has to be hand-bumped — and that can be bumped without anyone reading
    // what was added.
    expect(DRIFT_CHECK_IDS).toHaveLength(FROZEN_CHECK_IDS.length);
  });

  // The registry is FROZEN: report `checks[]` order and the CLI's status-line order
  // both derive from it, so the existing ids must keep their relative positions.
  // Asserted UNSORTED and literal — a sorted comparison cannot see a reorder.
  it('keeps every id in its frozen order (additive-only growth)', () => {
    expect([...DRIFT_CHECK_IDS]).toEqual([...FROZEN_CHECK_IDS]);
  });

  it('accepts the optional constitution inventory, including an untagged rule', () => {
    const r = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        constitution: {
          rules: [
            { name: 'Language Policy', severity: 'MUST', has_verify_hint: true, line: 10 },
            { name: 'Legacy rule', severity: null, has_verify_hint: false, line: 42 },
          ],
        },
      },
    });
    expect(r.success).toBe(true);
  });

  it('accepts constitution rule entries with optional check_id and coverage', () => {
    const r = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        constitution: {
          rules: [
            {
              name: 'Language Policy',
              severity: 'MUST',
              has_verify_hint: true,
              line: 10,
              check_id: 'language-policy-drift',
              coverage: 'prose files',
            },
            {
              name: 'TDD',
              severity: 'MUST',
              has_verify_hint: true,
              line: 20,
              check_id: 'test-provenance',
            },
            {
              name: 'Legacy rule',
              severity: null,
              has_verify_hint: false,
              line: 42,
              check_id: null,
            },
          ],
        },
      },
    });
    expect(r.success).toBe(true);
    if (r.success && r.data.structural.constitution) {
      expect(r.data.structural.constitution.rules[0]?.check_id).toBe('language-policy-drift');
      expect(r.data.structural.constitution.rules[0]?.coverage).toBe('prose files');
      expect(r.data.structural.constitution.rules[1]?.check_id).toBe('test-provenance');
      expect(r.data.structural.constitution.rules[1]?.coverage).toBeUndefined();
      expect(r.data.structural.constitution.rules[2]?.check_id).toBeNull();
    }
  });

  it('carries the optional stations declaration and still reads a report written before it', () => {
    const r = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        constitution: {
          rules: [
            { name: 'Language Policy', severity: 'MUST', has_verify_hint: true, line: 10, stations: 'all' },
            { name: 'One-way', severity: 'SHOULD', has_verify_hint: true, line: 20, stations: ['plan', 'review'] },
            { name: 'Undeclared', severity: 'MUST', has_verify_hint: true, line: 30, stations: null },
            { name: 'Legacy rule', severity: null, has_verify_hint: false, line: 42 },
          ],
        },
      },
    });
    expect(r.success).toBe(true);
    if (r.success && r.data.structural.constitution) {
      const rules = r.data.structural.constitution.rules;
      expect(rules[0]?.stations).toBe('all');
      expect(rules[1]?.stations).toEqual(['plan', 'review']);
      expect(rules[2]?.stations).toBeNull();
      expect('stations' in (rules[3] ?? {})).toBe(false);
    }
    const bad = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        constitution: { rules: [{ name: 'X', severity: 'MUST', has_verify_hint: true, line: 3, stations: 'plan' }] },
      },
    });
    expect(bad.success).toBe(false);
  });


  it('rejects an unknown severity and a non-positive line in the inventory', () => {
    for (const rule of [
      { name: 'X', severity: 'CRITICAL', has_verify_hint: false, line: 3 },
      { name: 'X', severity: 'MUST', has_verify_hint: false, line: 0 },
      { name: '', severity: 'MUST', has_verify_hint: false, line: 3 },
    ]) {
      const r = DriftReportSchema.safeParse({
        ...baseReport,
        structural: { ...baseReport.structural, constitution: { rules: [rule] } },
      });
      expect(r.success, JSON.stringify(rule)).toBe(false);
    }
  });

  it('stays valid without the constitution section (absent = no facts, not all-tagged)', () => {
    expect(DriftReportSchema.safeParse(baseReport).success).toBe(true);
  });

  it('rejects an unknown check id', () => {
    const r = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        checks: [...DRIFT_CHECK_IDS.map(passingCheck), { id: 'vibes', status: 'pass' }],
      },
    });
    expect(r.success).toBe(false);
  });
});

describe('knowledge_size structured finding field (REQ-TYPES-083)', () => {
  const withField = (knowledge_size: unknown) =>
    DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        findings: [
          {
            check: 'knowledge-size',
            severity: 'warn',
            source_path: 'prospec/index.md',
            detail: 'L1 file over token budget: 3118 tokens',
            knowledge_size,
          },
        ],
      },
      summary: { fail_count: 0, warn_count: 1, skipped_count: 0 },
    });

  const overFacts = {
    surface: 'L1 file',
    budget_key: 'l1_per_file',
    budget: 1500,
    actual: 3118,
    unit: 'tokens',
    tier: 'over',
    remedy: 'trim it, or move detail down into the L2 file that owns it',
  };

  it('accepts a knowledge-size finding carrying the structured facts', () => {
    const r = withField(overFacts);
    expect(r.success).toBe(true);
    expect(r.success ? r.data.structural.findings[0]!.knowledge_size : null).toEqual(overFacts);
  });

  it('accepts the headroom tier with no remedy (remedy is optional)', () => {
    const headroom = {
      surface: 'L1 file',
      budget_key: 'l1_per_file',
      budget: 1500,
      actual: 1276,
      unit: 'tokens',
      tier: 'headroom',
    };
    expect(withField(headroom).success).toBe(true);
  });

  it('is optional and additive — a finding without it still validates', () => {
    const r = DriftReportSchema.safeParse({
      ...baseReport,
      structural: {
        ...baseReport.structural,
        findings: [{ check: 'req-references', severity: 'fail', source_path: 'a.md', detail: 'x' }],
      },
      summary: { fail_count: 1, warn_count: 0, skipped_count: 0 },
    });
    expect(r.success).toBe(true);
    expect(r.success ? r.data.structural.findings[0]!.knowledge_size : 'MISSING').toBeUndefined();
  });

  it('rejects an unknown tier or unit, and a missing required sub-field', () => {
    expect(withField({ ...overFacts, tier: 'exceeded' }).success).toBe(false);
    expect(withField({ ...overFacts, unit: 'bytes' }).success).toBe(false);
    const noBudgetKey = {
      surface: 'L1 file',
      budget: 1500,
      actual: 3118,
      unit: 'tokens',
      tier: 'over',
    };
    expect(withField(noBudgetKey).success).toBe(false);
  });

  it('keeps the ratchet fields a resolved ratchet adds (REQ-TYPES-118)', () => {
    const grown = { ...overFacts, base_commit: 'a'.repeat(40), base_actual: 2900 };
    const absent = { ...overFacts, base_commit: 'a'.repeat(40), base_actual: null };
    const skipped = { ...overFacts, base_commit: 'a'.repeat(40), ratchet_skipped: 'symlink' };
    // a CRLF file: the carriage-return-free size the ratchet compared with base_actual
    const compared = { ...overFacts, base_commit: 'a'.repeat(40), base_actual: 2900, ratchet_actual: 2950 };
    for (const facts of [grown, absent, skipped, compared]) {
      const r = withField(facts);
      expect(r.success).toBe(true);
      expect(r.success ? r.data.structural.findings[0]!.knowledge_size : null).toEqual(facts);
    }
  });

  it('rejects malformed ratchet fields', () => {
    expect(withField({ ...overFacts, base_actual: -1 }).success).toBe(false);
    expect(withField({ ...overFacts, base_commit: '' }).success).toBe(false);
    expect(withField({ ...overFacts, ratchet_skipped: '' }).success).toBe(false);
    expect(withField({ ...overFacts, ratchet_actual: -1 }).success).toBe(false);
    expect(withField({ ...overFacts, ratchet_actual: 1.5 }).success).toBe(false);
  });
});

describe('ratchet_unresolvable structured finding field', () => {
  const finding = {
    check: 'knowledge-size',
    severity: 'fail',
    source_path: '.prospec.yaml',
    detail: 'knowledge.size_ratchet cannot be resolved',
  };
  const reportWith = (entry: object) => ({
    ...baseReport,
    structural: { ...baseReport.structural, findings: [entry] },
    summary: { ...baseReport.summary, fail_count: 1 },
  });

  it('preserves the structured cause on a report round trip', () => {
    const report = reportWith({ ...finding, ratchet_unresolvable: { cause: 'history' } });
    expect(DriftReportSchema.parse(JSON.parse(JSON.stringify(report)))).toEqual(report);
  });

  it('still accepts an older failure without the optional object', () => {
    const report = reportWith(finding);
    expect(DriftReportSchema.parse(report)).toEqual(report);
  });

  it('rejects an unknown cause', () => {
    const report = reportWith({ ...finding, ratchet_unresolvable: { cause: 'unknown' } });
    expect(DriftReportSchema.safeParse(report).success).toBe(false);
  });
});

describe('DriftReportInvalid', () => {
  it('carries code and an actionable suggestion', () => {
    const err = new DriftReportInvalid('prospec-report.json', 'semantic.status invalid');
    expect(err.code).toBe('DRIFT_REPORT_INVALID');
    expect(err.suggestion).toBe(
      'Regenerate the report with `prospec check --json` — do not edit it by hand',
    );
    expect(err.message).toContain('prospec-report.json');
  });
});

describe('snapshot trace compatibility', () => {
  it('retains versioned snapshot diagnostics without changing check order', () => {
    const trace = { fingerprint_version: 'snapshot-v2', scope: 'repository-inputs-v2', head: 'abc', reason: 'unreadable' };
    const report = DriftReportSchema.parse({ ...baseReport, snapshot: trace });
    expect(report).toHaveProperty('snapshot', trace);
    expect(report.structural.checks.map((c) => c.id)).toEqual(DRIFT_CHECK_IDS);
  });
});


describe('certified test reuse report', () => {
  const reuse = {
    attempt_id: 'run-1', date: '2026-10-13T00:00:00Z', command: 'node test.js', exit_code: 0,
    test_policy: { version: 1, excluded_path: 'prospec/ai-knowledge' },
    reason: 'Compatible effective inputs; Knowledge excluded by policy',
  };

  it('retains target-scoped run facts alongside the full repository identity', () => {
    const report = {
      ...baseReport, change_digest: 'full-digest',
      snapshot: { fingerprint_version: 'snapshot-v2', scope: 'repository-inputs-v2' },
      test_evidence: { target: reuse },
    };
    expect(DriftReportSchema.parse(report)).toEqual(report);
    expect(DriftReportSchema.parse(baseReport)).not.toHaveProperty('test_evidence');
  });

  it.each([
    { exit_code: 1 }, { attempt_id: '' }, { date: '' }, { command: '' }, { reason: '' },
    { test_policy: { version: 2, excluded_path: 'knowledge' } },
    { test_policy: undefined },
  ])('rejects an incomplete or uncertified reuse payload %j', (patch) => {
    expect(DriftReportSchema.safeParse({ ...baseReport, test_evidence: { target: { ...reuse, ...patch } } }).success).toBe(false);
  });
});
