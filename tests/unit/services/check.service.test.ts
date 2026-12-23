import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  chmodSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { execute, CI_WORKFLOW_PATH, CI_COMMENT_WORKFLOW_PATH } from '../../../src/services/check.service.js';
import { collectModuleDigests } from '../../../src/lib/drift-sources.js';
import { assessCurrentTestEvidence } from '../../../src/lib/drift-assessment.js';
import { REVIEW_MERGE_TEST_EVIDENCE_POLICY } from '../../../src/types/station.js';
import { resolveLanguageScope } from '../../../src/lib/language-policy.js';
import { languagePolicyRule } from '../../../src/lib/constitution-rules.js';
import type { ProspecConfig } from '../../../src/types/config.js';
import { parseYaml } from '../../../src/lib/yaml-utils.js';
import { readChangeMetadata } from '../../../src/lib/change-metadata.js';
import { MetadataWriteError } from '../../../src/types/errors.js';
import { mergeCleanReview } from '../../helpers/review.js';
import {
  DriftReportSchema,
  DRIFT_CHECK_IDS,
  DRIFT_REPORT_FILENAME,
} from '../../../src/types/drift-report.js';

// check.service drives fast-glob + git collectors — real temp dirs, like scanner.test.ts.

// Each test here spawns real `git` (and, in the record paths, the project's test
// command) against a temp repo — 1-2s per test idle, several times that under full
// parallel-suite contention. vitest's 5s default then times out load-dependently,
// which is intolerable for THIS change specifically: `--record-tests` stamps the
// suite's exit code into `test_provenance`, so a flaky suite makes the
// `test-provenance` verdict non-deterministic. Same precedent as tests/e2e/cli.test.ts.
// 90s, not 30s: the `--record-tests` cases run the project's real test command in
// a child process. 30s held for a bare `pnpm test` but not when the suite is
// itself nested inside another node process — which is what
// `prospec check --record-tests` does, so the one run whose result is RECORDED was
// the likeliest to time out. A genuinely hung test still fails here, just later.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

// Lets one --scoped case edit the configuration right after execute() has read it,
// before the queue turn re-reads it (review R1-3).
const afterConfigRead = vi.hoisted(() => ({ once: null as (() => void) | null }));
vi.mock('../../../src/lib/config.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/lib/config.js')>();
  return {
    ...actual,
    readConfig: async (...args: Parameters<typeof actual.readConfig>) => {
      const config = await actual.readConfig(...args);
      const hook = afterConfigRead.once; afterConfigRead.once = null; hook?.();
      return config;
    },
  };
});

// Lets one --init-ci case fail a chosen write; every other write passes through.
const writeFailure = vi.hoisted(() => ({ path: undefined as string | undefined }));
vi.mock('../../../src/lib/fs-utils.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/lib/fs-utils.js')>();
  return {
    ...actual,
    atomicWrite: (...args: Parameters<typeof actual.atomicWrite>) => {
      if (writeFailure.path !== undefined && args[0] === writeFailure.path) {
        return Promise.reject(new Error('simulated write failure'));
      }
      return actual.atomicWrite(...args);
    },
  };
});

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), 'check-service-'));
  write(
    '.prospec.yaml',
    [
      'version: "1.0"',
      'project:',
      '  name: t',
      'paths:',
      '  base_dir: prospec',
      'knowledge:',
      '  base_path: prospec/ai-knowledge',
      'tech_stack:',
      '  language: typescript',
      '  package_manager: pnpm',
    ].join('\n'),
  );
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

function write(relPath: string, content: string): void {
  const abs = path.join(tmpDir, relPath);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

describe('check.service execute', () => {
  // Same class of gap as the spec-counters wiring below: the collector's own unit
  // test proves a promoted convention is graded `l1`, but nothing proved the
  // SERVICE hands it the list — replacing the argument with a literal `[]` left
  // all 3,287 tests green. `additional_core_conventions` is what index.md lists
  // under "Core Conventions (L1)", so mis-wiring it grades that file against
  // 10,000 instead of 1,800: a budget silently exempting the file its own index.md
  // declares.
  it('wires additional_core_conventions into the knowledge-size collector (REQ-SERVICES-065)', async () => {
    write('prospec/index.md', 'A'.repeat(40));
    write('prospec/ai-knowledge/_conventions.md', 'C'.repeat(40));
    // 8,000 tokens: over l1_per_file (1,800) but under demand_knowledge_per_file
    // (10,000), so the two kinds give opposite verdicts on the same file.
    write('prospec/ai-knowledge/_team-style.md', 'T'.repeat(32_000));
    write('.prospec.yaml', [
      'project:',
      '  name: t',
      'knowledge:',
      '  additional_core_conventions:',
      '    - _team-style.md',
    ].join('\n'));

    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    const finding = result.report.structural.findings.find(
      (f) => f.check === 'knowledge-size' && f.source_path.endsWith('_team-style.md'),
    );
    expect(finding, 'a promoted convention over l1_per_file must warn').toBeDefined();
    expect(finding!.detail).toContain('l1_per_file');
    expect(finding!.detail).not.toContain('demand_knowledge_per_file');
  });

  // Exactly the gap above, one collector over: the staleness exclusion moved from
  // a hardcoded constant to project config, but every test for it calls the
  // collector directly and passes the list by hand. Hardcoding `[]` at BOTH
  // service call sites — the whole feature inert — left all 3,762 tests green.
  it('wires knowledge.generated_artifacts into the git-timestamp collector (REQ-LIB-039)', async () => {
    const git = (args: string[], date?: string) =>
      execFileSync('git', args, {
        cwd: tmpDir,
        stdio: 'pipe',
        encoding: 'utf-8',
        env: date
          ? { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
          : process.env,
      });
    const declare = (generated: string[]) =>
      write(
        '.prospec.yaml',
        [
          'project:',
          '  name: t',
          'knowledge:',
          '  base_path: prospec/ai-knowledge',
          ...(generated.length > 0
            ? ['  generated_artifacts:', ...generated.map((g) => `    - ${g}`)]
            : []),
        ].join('\n'),
      );
    const libIsStale = async (): Promise<boolean | undefined> => {
      const result = await execute({ cwd: tmpDir });
      if (result.kind !== 'report') throw new Error('expected report');
      return result.report.structural.knowledge_health?.modules.find((m) => m.name === 'lib')
        ?.stale;
    };

    write('prospec/index.md', 'index\n');
    write(
      'prospec/ai-knowledge/module-map.yaml',
      // Re-stamped below, once the authored source exists (REQ-LIB-015).
      'modules:\n  - name: lib\n    paths:\n      - "src/lib"\n    keywords:\n      - lib\n',
    );
    write('prospec/ai-knowledge/modules/lib/README.md', '# lib\n');
    git(['init', '-q']);
    git(['config', 'user.email', 'test@test.dev']);
    git(['config', 'user.name', 'test']);
    write('src/lib/authored.ts', 'export const a = 1;\n');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'authored'], '2026-06-10T00:00:00+00:00');
    // The confirmation `knowledge verify` records for the authored source.
    const stamped = collectModuleDigests(tmpDir, { modules: [{ name: 'lib', paths: ['src/lib'], keywords: ['lib'] }] }, {
      knowledgePath: path.join(tmpDir, 'prospec/ai-knowledge'),
      specsPath: path.join(tmpDir, 'prospec/specs'),
      generatedArtifacts: [],
    }).get('lib')!.digest!;
    write(
      'prospec/ai-knowledge/module-map.yaml',
      'modules:\n  - name: lib\n    paths:\n      - "src/lib"\n    keywords:\n      - lib\n' +
        `    last_verified: "2026-06-11T00:00:00+00:00"\n    source_digest: "${stamped}"\n`,
    );

    // Build output regenerated AFTER the README — the case the exclusion exists
    // for, since no README edit could honestly clear the resulting WARN.
    write('src/lib/generated.ts', 'export const g = 1;\n');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'regenerate'], '2026-06-12T00:00:00+00:00');

    declare(['src/lib/generated.ts']);
    expect(await libIsStale(), 'a declared generated artifact must not make the module stale').toBe(
      false,
    );

    // Same repository, same commits — only the configuration changes. Both
    // directions are asserted so the service cannot pass a constant and pass.
    declare([]);
    expect(await libIsStale(), 'with nothing declared that commit counts as source').toBe(true);
  });

  // Nothing pinned this wiring: pointing the collector at a non-existent
  // directory left the entire suite green, and `spec-counters` would have skipped
  // in every real project forever. The check's own unit tests call the evaluator
  // directly and never reach check.service.
  it('wires spec-counters to the resolved features directory (REQ-SERVICES-077)', async () => {
    write(
      'prospec/specs/features/a.md',
      [
        '---',
        'feature: a',
        'status: active',
        'story_count: 4',
        'req_count: 9',
        '---',
        '',
        '### US-1: one story, not four',
        '',
        '#### REQ-A-001: one REQ, not nine',
      ].join('\n'),
    );

    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    const outcome = result.report.structural.checks.find((c) => c.id === 'spec-counters');
    expect(outcome?.status).toBe('warn');
    const findings = result.report.structural.findings.filter((f) => f.check === 'spec-counters');
    expect(findings.map((f) => f.source_path)).toEqual([
      'prospec/specs/features/a.md',
      'prospec/specs/features/a.md',
    ]);
    expect(findings.map((f) => f.detail).join('\n')).toMatch(/story_count 4.*1/s);
    expect(findings.map((f) => f.detail).join('\n')).toMatch(/req_count 9.*1/s);
  });

  it('reads the OVERRIDDEN specs path, never a re-derived one', async () => {
    write(
      '.prospec.yaml',
      [
        'version: "1.0"',
        'project:',
        '  name: t',
        'paths:',
        '  base_dir: docs-base',
        'knowledge:',
        '  base_path: docs-base/ai-knowledge',
      ].join('\n'),
    );
    write(
      'docs-base/specs/features/a.md',
      ['---', 'feature: a', 'status: active', 'story_count: 3', 'req_count: 0', '---', '', '# a'].join('\n'),
    );

    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    const findings = result.report.structural.findings.filter((f) => f.check === 'spec-counters');
    expect(findings).toHaveLength(1);
    expect(findings[0]!.source_path).toBe('docs-base/specs/features/a.md');
  });

  it('produces a schema-valid report and writes it with --json', async () => {
    write('prospec/specs/features/a.md', '#### REQ-A-001: Thing\nsee REQ-A-001\n');
    const result = await execute({ cwd: tmpDir, json: true });
    expect(result.kind).toBe('report');
    if (result.kind !== 'report') return;
    expect(result.hasFail).toBe(false);
    expect(result.reportPath).toBe(path.resolve(tmpDir, DRIFT_REPORT_FILENAME));
    const onDisk = JSON.parse(readFileSync(result.reportPath!, 'utf-8'));
    expect(DriftReportSchema.safeParse(onDisk).success).toBe(true);
  });

  it('skips unavailable sources and checks config paths without a module map (FR-007)', async () => {
    // no specs, no knowledge, no module paths, no .prospec/changes, no git repo,
    // no feature-map.yaml, no CONSTITUTION.md
    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    for (const check of result.report.structural.checks) {
      if (check.id === 'unsupported-module-path') {
        expect(check.status).toBe('pass');
        continue;
      }
      expect(check.status, `check ${check.id} must skip in an empty project`).toBe('skipped');
      // Every skip explains itself; most say the source is unavailable, but
      // artifact-language skips for a different reason (its language name is
      // absent from the script table), and a blanket phrase assertion would
      // force it to lie about why.
      expect(check.reason ?? '', `check ${check.id} must state why it skipped`).not.toBe('');
    }
    const artifactLanguage = result.report.structural.checks.find(
      (c) => c.id === 'artifact-language',
    );
    expect(artifactLanguage?.reason).toContain('not in the script table');
    expect(result.report.summary.skipped_count).toBe(DRIFT_CHECK_IDS.length - 1);
    expect(result.report.structural.checks).toHaveLength(DRIFT_CHECK_IDS.length);
    expect(result.hasFail).toBe(false);
    // no facts → no inventory section at all (absent, not empty-and-passing)
    expect(result.report.structural.constitution).toBeUndefined();
  });

  it('populates structural.constitution.rules[] with check_id and coverage (REQ-LIB-032)', async () => {
    write(
      'prospec/CONSTITUTION.md',
      [
        '## Principles',
        '',
        '### [MUST] Language Policy',
        '**Description**: Language policy.',
        '**Verify**: check: language-policy-drift; covers: change artifacts only.',
        '',
        '### [SHOULD] Freeform Rule',
        '**Description**: Freeform.',
        '**Verify**: Manual check only.',
      ].join('\n'),
    );
    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    const rules = result.report.structural.constitution?.rules;
    expect(rules).toBeDefined();
    expect(rules).toHaveLength(2);
    expect(rules?.[0]).toMatchObject({
      name: 'Language Policy',
      severity: 'MUST',
      has_verify_hint: true,
      check_id: 'language-policy-drift',
      coverage: 'change artifacts only',
    });
    expect(rules?.[1]).toMatchObject({
      name: 'Freeform Rule',
      severity: 'SHOULD',
      has_verify_hint: true,
    });
    expect(rules?.[1]?.check_id).toBeUndefined();
    expect(rules?.[1]?.coverage).toBeUndefined();
  });

  it('warns via knowledge-size on an over-budget module README (SC-001/SC-002)', async () => {
    write('prospec/index.md', '# small index\n'); // well within L1 budget
    write('prospec/ai-knowledge/modules/big/README.md', 'x'.repeat(4400)); // ~1100 tokens > 1000
    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    const size = result.report.structural.checks.find((c) => c.id === 'knowledge-size');
    expect(size?.status).toBe('warn');
    const finding = result.report.structural.findings.find(
      (f) => f.check === 'knowledge-size' && f.source_path.endsWith('big/README.md'),
    );
    expect(finding?.severity).toBe('warn');
    expect(finding?.detail).toContain('token budget');
  });

  it('runs feature-map governance when feature-map.yaml is present (wired into the report)', async () => {
    write(
      'prospec/ai-knowledge/module-map.yaml',
      'modules:\n  - name: lib\n    paths: [src/lib]\n    keywords: []\n  - name: types\n    paths: [src/types]\n    keywords: []\n',
    );
    write('prospec/specs/features/alpha.md', '---\nfeature: alpha\nstatus: active\n---\n#### REQ-LIB-001: A\n#### REQ-TYPES-002: B\n');
    // alpha declares only [lib], but owns REQ-TYPES-002 → feature→module edge violated (fail)
    write('prospec/ai-knowledge/feature-map.yaml', 'features:\n  - feature: alpha\n    modules: [lib]\n    status: active\n');
    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    expect(result.report.structural.checks.find((c) => c.id === 'feature-modules')?.status).toBe('fail');
    expect(result.report.structural.checks.find((c) => c.id === 'dangling-prefix')?.status).toBe('pass');
    expect(result.hasFail).toBe(true);
    expect(
      result.report.structural.findings.find((f) => f.check === 'feature-modules')?.detail,
    ).toContain('types');
  });

  it('fails loud when feature-map.yaml is present but schema-invalid', async () => {
    write('prospec/specs/features/alpha.md', '#### REQ-LIB-001: A\n');
    write('prospec/ai-knowledge/feature-map.yaml', 'features:\n  - feature: alpha\n    status: bogus\n');
    await expect(execute({ cwd: tmpDir })).rejects.toMatchObject({ code: 'MODULE_DETECTION_ERROR' });
  });

  it.each(['warn', 'fail'] as const)('preserves the %s report and verdict when unknown auto-draft groups fail alongside known groups', async (severity) => {
    write('prospec/specs/features/a.md', '#### REQ-A-001: Thing\n');
    write('prospec/ai-knowledge/module-map.yaml', 'modules:\n  - name: services\n    paths: [src/services/**]\n    keywords: [services]\n');
    const content = severity === 'fail' ? 'mentions REQ-GONE-007\n' : 'A'.repeat(24_000);
    write('prospec/index.md', content);
    write('prospec/ai-knowledge/modules/services/README.md', content);

    const result = await execute({ cwd: tmpDir, json: true, autoDraft: true });
    if (result.kind !== 'report') throw new Error('expected report');
    expect(result.autoDraftError).toBeUndefined();
    expect(result.autoDraftResult!.failedCount).toBeGreaterThan(0);
    expect(result.autoDraftResult!.createdCount).toBeGreaterThan(0);
    expect(result.hasFail).toBe(severity === 'fail');
    expect(result.hasFail).toBe(result.report.summary.fail_count > 0);
    expect(JSON.parse(readFileSync(result.reportPath!, 'utf8'))).toEqual(result.report);
    for (const change of result.autoDraftResult!.changes) {
      const directory = path.resolve(tmpDir, change.changeDir);
      if (change.action === 'failed') {
        expect(change.skipReason).toMatch(/scope|related-module/i);
        expect(existsSync(directory)).toBe(false);
      } else if (change.action === 'created') {
        const metadata = parseYaml<{ related_modules: string[] }>(readFileSync(path.join(directory, 'metadata.yaml'), 'utf8'));
        expect(metadata.related_modules).toEqual(['services']);
      }
    }
  });

  it('reports hasFail on a dangling REQ reference', async () => {
    write('prospec/specs/features/a.md', '#### REQ-A-001: Thing\n');
    write('prospec/index.md', 'mentions REQ-GONE-007\n');
    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    expect(result.hasFail).toBe(true);
    const finding = result.report.structural.findings.find((f) => f.check === 'req-references');
    expect(finding?.detail).toContain('REQ-GONE-007');
  });

  it('skips knowledge-health when module-map.yaml is missing — no phantom modules', async () => {
    write('prospec/specs/features/a.md', '#### REQ-A-001: Thing\n');
    write('src/cli/x.ts', '');
    execFileSync('git', ['init', '-q'], { cwd: tmpDir, stdio: 'pipe' });
    execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    const health = result.report.structural.checks.find((c) => c.id === 'knowledge-health');
    expect(health?.status).toBe('skipped');
    expect(health?.reason).toContain('module boundaries unknown');
    expect(result.report.structural.knowledge_health).toBeUndefined();
    // constitution fallback still CHECKS import direction (proposal edge-case semantics)
    const direction = result.report.structural.checks.find((c) => c.id === 'import-direction');
    expect(direction?.status).toBe('pass');
  });

  it('fails loudly on a schema-invalid module-map instead of silently swapping rulesets', async () => {
    write('prospec/specs/features/a.md', '#### REQ-A-001: Thing\n');
    write('prospec/ai-knowledge/module-map.yaml', 'modules:\n  - nome: typo\n');
    await expect(execute({ cwd: tmpDir })).rejects.toMatchObject({
      code: 'MODULE_DETECTION_ERROR',
    });
  });

  it('clamps module-map paths that escape the repo (never scanned or read)', async () => {
    write('prospec/specs/features/a.md', '#### REQ-A-001: Thing\n');
    write('src/cli/x.ts', '');
    write(
      'prospec/ai-knowledge/module-map.yaml',
      ['modules:', '  - name: evil', '    paths:', '      - ../../', '    keywords: []'].join('\n'),
    );
    execFileSync('git', ['init', '-q'], { cwd: tmpDir, stdio: 'pipe' });
    execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    // all of the module's paths were clamped away → no module path exists → honest skip
    const direction = result.report.structural.checks.find((c) => c.id === 'import-direction');
    expect(direction?.status).toBe('skipped');
    expect(direction?.reason).toContain('no JavaScript/TypeScript source');
    expect(result.hasFail).toBe(false);
  });

  it('does not write a report without --json', async () => {
    write('prospec/specs/features/a.md', '#### REQ-A-001: Thing\n');
    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    expect(result.reportPath).toBeUndefined();
    expect(existsSync(path.join(tmpDir, DRIFT_REPORT_FILENAME))).toBe(false);
  });
});

describe('check.service review-provenance', () => {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: tmpDir, stdio: 'pipe', encoding: 'utf-8' });
  function initGitChange(scale = 'standard'): void {
    git('init', '-q');
    git('config', 'user.email', 'test@test.dev');
    git('config', 'user.name', 'test');
    write('src/lib/x.ts', 'export const a = 1;\n');
    write(
      '.prospec/changes/c1/metadata.yaml',
      `name: c1\ncreated_at: 2026-07-13T09:51:00.000Z\nstatus: implemented\nscale: ${scale}\n`,
    );
    git('add', '.');
    git('commit', '-q', '-m', 'init');
  }
  const provenance = (r: Awaited<ReturnType<typeof execute>>) => {
    if (r.kind !== 'report') throw new Error('expected report');
    return r.report.structural.checks.find((c) => c.id === 'review-provenance');
  };

  it('fails when an implemented change has no recorded review', async () => {
    initGitChange();
    const result = await execute({ cwd: tmpDir });
    expect(provenance(result)?.status).toBe('fail');
    if (result.kind === 'report') expect(result.hasFail).toBe(true);
  });

  it('refuses to mint a baseline without an accepted merge', async () => {
    initGitChange();
    const file = path.join(tmpDir, '.prospec/changes/c1/metadata.yaml');
    const before = readFileSync(file);
    await expect(execute({ cwd: tmpDir, recordReview: true })).rejects.toThrow(/review merge/);
    expect(readFileSync(file)).toEqual(before);
  });

  it.each(['metadata.yaml', 'review.md', 'delta-spec.md'])('refuses a concurrent %s edit under the baseline write claim', async name => {
    initGitChange();
    await mergeCleanReview(tmpDir, 'c1');
    const dir = path.join(tmpDir, '.prospec/changes/c1');
    const file = path.join(dir, 'metadata.yaml');
    const before = readFileSync(file, 'utf8');
    const writeFile = fs.promises.writeFile;
    const spy = vi.spyOn(fs.promises, 'writeFile').mockImplementation(async (...args) => {
      await writeFile(...args);
      if (path.basename(String(args[0])).startsWith('metadata.yaml.tmp.')) {
        fs.appendFileSync(path.join(dir, name), '# concurrent edit\n');
      }
    });
    try {
      await expect(execute({ cwd: tmpDir, recordReview: true })).rejects.toMatchObject({ details: { metadata_published: false } });
      expect(readFileSync(path.join(dir, name), 'utf8')).toContain('# concurrent edit');
      expect(readFileSync(file, 'utf8')).toBe(before + (name === 'metadata.yaml' ? '# concurrent edit\n' : ''));
    } finally { spy.mockRestore(); }
  });

  it.each(['code', 'delta', 'review', 'request_id', 'base_digest', 'artifact_digest', 'attempt_id', 'legacy', 'newer WARN', 'pending', 'status'])(
    'preserves prior evidence when the latest review cannot be certified (%s)', async (kind) => {
      initGitChange();
      const dir = '.prospec/changes/c1';
      const file = path.join(tmpDir, dir, 'metadata.yaml');
      write(`${dir}/delta-spec.md`, '# Reviewed\n');
      await mergeCleanReview(tmpDir, 'c1');
      expect(await execute({ cwd: tmpDir, recordReview: true, gradedBy: 'in-session' })).toMatchObject({ recorded: true });
      const { doc, metadata } = readChangeMetadata(file, 'c1');
      const index = metadata.quality_log!.length - 1;
      const accepted = metadata.quality_log![index]!;
      const review = path.join(tmpDir, dir, 'review.md');
      if (kind === 'code') write('src/lib/x.ts', 'export const a = 2;\n');
      else if (kind === 'delta') write(`${dir}/delta-spec.md`, '# Changed\n');
      else if (kind === 'review') writeFileSync(review, readFileSync(review, 'utf8') + 'Altered\n');
      else {
        if (kind === 'status') doc.set('status', 'tasks');
        else if (kind === 'pending') doc.addIn(['quality_log'], {
          skill: 'prospec-escalation', date: '2026-10-05', result: 'WARN', warnings: [],
          escalation: { kind: 'trigger', station: 'prospec-verify', event_id: 'event', trigger: 'station_retry_limit_exceeded' },
        });
        else if (kind === 'newer WARN') doc.addIn(['quality_log'], { ...accepted, result: 'WARN' });
        else if (kind === 'legacy') expect(doc.deleteIn(['quality_log', index, 'accepted', 'review_input_digest'])).toBe(true);
        else if (kind === 'attempt_id') doc.setIn(['quality_log', index, kind], 'other');
        else doc.setIn(['quality_log', index, 'accepted', kind], 'other');
        writeFileSync(file, doc.toString());
      }
      const before = readFileSync(file);
      await expect(execute({ cwd: tmpDir, recordReview: true, gradedBy: 'fresh-subagent' })).rejects.toThrow();
      expect(readFileSync(file)).toEqual(before);
    },
  );

  it('--record-review writes the baseline and clears the gate', async () => {
    initGitChange();
    await mergeCleanReview(tmpDir, 'c1');
    const rec = await execute({ cwd: tmpDir, recordReview: true });
    expect(rec.kind).toBe('record-review');
    if (rec.kind !== 'record-review') return;
    expect(rec.recorded).toBe(true);
    const meta = readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf-8');
    expect(meta).toContain('review_provenance:');
    expect(meta).toMatch(/digest:/);
    expect(provenance(await execute({ cwd: tmpDir }))?.status).toBe('pass');
  });

  it('writes recognized review scope and keeps it current across commit', async () => {
    initGitChange();
    await mergeCleanReview(tmpDir, 'c1');
    await execute({ cwd: tmpDir, recordReview: true });
    const meta = parseYaml<{ review_provenance: Record<string, unknown> }>(readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf8'));
    expect(meta.review_provenance).toMatchObject({ fingerprint_version: 'snapshot-v2', scope: 'repository-inputs-v2' });
    git('add', '.'); git('commit', '-qm', 'equivalent inputs');
    expect(provenance(await execute({ cwd: tmpDir }))?.status).toBe('pass');
  });

  it('records review_provenance.graded_by when --graded-by is supplied', async () => {
    initGitChange();
    await mergeCleanReview(tmpDir, 'c1');
    await execute({ cwd: tmpDir, recordReview: true, gradedBy: 'in-session' });
    const meta = readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf-8');
    // structural, not substring: the field must sit INSIDE review_provenance —
    // a mutation writing it to the document root would satisfy a whole-file
    // toContain (review TQ-4)
    const parsed = parseYaml<{ review_provenance?: { graded_by?: string } }>(meta);
    expect(parsed.review_provenance?.graded_by).toBe('in-session');
  });

  it('omits review_provenance.graded_by when --graded-by is absent (backward-compatible)', async () => {
    initGitChange();
    await mergeCleanReview(tmpDir, 'c1');
    await execute({ cwd: tmpDir, recordReview: true });
    const meta = readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf-8');
    const parsed = parseYaml<{ review_provenance?: Record<string, unknown> }>(meta);
    expect(parsed.review_provenance).toBeDefined();
    expect(parsed.review_provenance).not.toHaveProperty('graded_by');
    expect(meta).not.toContain('graded_by:');
  });

  it('goes stale when code changes after the recorded review', async () => {
    initGitChange();
    await mergeCleanReview(tmpDir, 'c1');
    await execute({ cwd: tmpDir, recordReview: true });
    write('src/lib/x.ts', 'export const a = 2;\n'); // edit after review
    expect(provenance(await execute({ cwd: tmpDir }))?.status).toBe('fail');
  });

  it('exempts a PROVEN backfill (backfill-draft.md present) from the review gate', async () => {
    initGitChange('backfill');
    write('.prospec/changes/c1/backfill-draft.md', '# draft\n');
    expect(provenance(await execute({ cwd: tmpDir }))?.status).toBe('pass');
  });

  // --- delta-spec provenance (REQ-SERVICES-082 / REQ-LIB-045) ---------------
  const deltaSpecCheck = (r: Awaited<ReturnType<typeof execute>>) => {
    if (r.kind !== 'report') throw new Error('expected report');
    return r.report.structural.checks.find((c) => c.id === 'delta-spec-provenance');
  };

  it('--record-review stamps BOTH baselines in one write', async () => {
    initGitChange();
    write('.prospec/changes/c1/delta-spec.md', '**Spec:**\nbody\n');
    await mergeCleanReview(tmpDir, 'c1');
    const rec = await execute({ cwd: tmpDir, recordReview: true });
    if (rec.kind !== 'record-review') throw new Error('expected record-review');
    expect(rec.recorded).toBe(true);
    expect(rec.deltaSpecSkipped).toBeUndefined();
    const meta = readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf-8');
    expect(meta).toContain('review_provenance:');
    expect(meta).toContain('delta_spec_provenance:');
    expect(deltaSpecCheck(await execute({ cwd: tmpDir }))?.status).toBe('pass');
  });

  // The failure the whole check exists for: review corrected a REQ, the landing
  // block was updated afterwards (or not at all), and archive would graduate text
  // no review round ever saw. Note that editing ONLY the delta-spec leaves
  // review-provenance green — that is precisely the blind spot being closed.
  it('goes stale when the delta-spec changes after the baseline, while review-provenance stays green', async () => {
    initGitChange();
    write('.prospec/changes/c1/delta-spec.md', '**Spec:**\npre-review body\n');
    await mergeCleanReview(tmpDir, 'c1');
    await execute({ cwd: tmpDir, recordReview: true });
    write('.prospec/changes/c1/delta-spec.md', '**Spec:**\ncorrected body\n');
    const after = await execute({ cwd: tmpDir });
    expect(deltaSpecCheck(after)?.status).toBe('fail');
    expect(provenance(after)?.status).toBe('pass');
  });

  it('fails an audited change that carries a delta-spec but no recorded baseline', async () => {
    initGitChange();
    write('.prospec/changes/c1/delta-spec.md', '**Spec:**\nbody\n');
    expect(deltaSpecCheck(await execute({ cwd: tmpDir }))?.status).toBe('fail');
  });

  it('passes a change with no delta-spec, and says so when recording', async () => {
    initGitChange('quick');
    await mergeCleanReview(tmpDir, 'c1');
    const rec = await execute({ cwd: tmpDir, recordReview: true });
    if (rec.kind !== 'record-review') throw new Error('expected record-review');
    expect(rec.recorded).toBe(true);
    expect(rec.deltaSpecSkipped).toBe(true);
    const meta = readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf-8');
    expect(meta).not.toContain('delta_spec_provenance:');
    expect(deltaSpecCheck(await execute({ cwd: tmpDir }))?.status).toBe('pass');
  });

  // Aligned with test-provenance by #103: `scale` alone is hand-editable.
  it('grants no review exemption to an unproven backfill (no backfill-draft.md)', async () => {
    initGitChange('backfill');
    expect(provenance(await execute({ cwd: tmpDir }))?.status).toBe('fail');
  });
});

describe('check.service metadata-completeness', () => {
  const completeness = (r: Awaited<ReturnType<typeof execute>>) => {
    if (r.kind !== 'report') throw new Error('expected report');
    return r.report.structural.checks.find((c) => c.id === 'metadata-completeness');
  };

  it('fails a change whose metadata omits required fields', async () => {
    write('.prospec/changes/c1/metadata.yaml', 'status: implemented\nscale: quick\n');
    const result = await execute({ cwd: tmpDir });
    expect(completeness(result)?.status).toBe('fail');
    if (result.kind === 'report') expect(result.hasFail).toBe(true);
  });

  it('passes when every change carries the required fields', async () => {
    write(
      '.prospec/changes/c1/metadata.yaml',
      'name: c1\ncreated_at: "2026-07-05"\nstatus: implemented\nscale: full\n',
    );
    expect(completeness(await execute({ cwd: tmpDir }))?.status).toBe('pass');
  });
});

describe('check.service --init-ci (REQ-SERVICES-027, REQ-TEMPLATES-091)', () => {
  const read = (rel: string) => readFileSync(path.join(tmpDir, rel), 'utf-8');
  const statuses = (result: Awaited<ReturnType<typeof execute>>) => {
    if (result.kind !== 'init-ci') throw new Error('expected init-ci');
    return result.files.map((f) => [f.path, f.status]);
  };
  // Absolute, as the service resolves them — a relative form would carry the platform separator.
  const CHECK = () => path.resolve(tmpDir, CI_WORKFLOW_PATH);
  const COMMENT = () => path.resolve(tmpDir, CI_COMMENT_WORKFLOW_PATH);
  // Line-based: a Windows checkout renders the templates with CRLF line endings.
  const hasBashShell = (step: string) => step.split(/\r?\n/).some((line) => line.trim() === 'shell: bash');
  const stepFrom = (content: string, name: string) => {
    const start = content.indexOf(`- name: ${name}`);
    expect(start, `step "${name}" not found`).toBeGreaterThan(-1);
    const next = content.indexOf('- name: ', start + 1);
    return content.slice(start, next === -1 ? undefined : next);
  };
  afterEach(() => {
    writeFailure.path = undefined;
  });

  it('scaffolds the hardened check and comment workflows with the project package manager', async () => {
    const result = await execute({ cwd: tmpDir, initCi: true });
    expect(statuses(result)).toEqual([
      [CHECK(), 'created'],
      [COMMENT(), 'created'],
    ]);
    const check = read(CI_WORKFLOW_PATH);
    const comment = read(CI_COMMENT_WORKFLOW_PATH);
    // every third-party action in BOTH files pinned to a full commit SHA
    for (const content of [check, comment]) {
      const uses = content.match(/uses: .*/g) ?? [];
      expect(uses.length).toBeGreaterThan(0);
      for (const line of uses) expect(line).toMatch(/@[0-9a-f]{40} # v\d/);
    }
    expect(check).toContain('pnpm exec prospec check --strict --json');
    expect(check).toContain('permissions:');
    expect(check).toContain('fetch-depth: 0');
    expect(check).not.toContain('pull-requests');
    // the strict-gate step pipes through tee — without an explicit bash shell
    // (pipefail), tee's exit 0 would mask the gate's exit 1
    expect(hasBashShell(stepFrom(check, 'Run prospec check (strict gate)'))).toBe(true);
    // the verification is bash ([[ =~ ]]), and the comment body is an indented code
    // block (unescapable), never a fence, capped in size
    expect(hasBashShell(stepFrom(comment, 'Verify the pull request'))).toBe(true);
    const compose = stepFrom(comment, 'Compose comment body');
    expect(compose).toContain("sed 's/^/    /'");
    expect(compose).toContain('head -c 60000');
    expect(compose).not.toContain('```');
  });

  it('writes neither file beside an existing check workflow, reporting the comment workflow skipped', async () => {
    write(CI_WORKFLOW_PATH, 'user-edited\n');
    expect(statuses(await execute({ cwd: tmpDir, initCi: true }))).toEqual([
      [CHECK(), 'exists'],
      [COMMENT(), 'skipped'],
    ]);
    expect(read(CI_WORKFLOW_PATH)).toBe('user-edited\n');
    expect(existsSync(path.join(tmpDir, CI_COMMENT_WORKFLOW_PATH))).toBe(false);
  });

  it('reports an existing comment workflow as existing beside an existing check workflow', async () => {
    write(CI_WORKFLOW_PATH, 'check\n');
    write(CI_COMMENT_WORKFLOW_PATH, 'comment\n');
    expect(statuses(await execute({ cwd: tmpDir, initCi: true }))).toEqual([
      [CHECK(), 'exists'],
      [COMMENT(), 'exists'],
    ]);
    expect(read(CI_COMMENT_WORKFLOW_PATH)).toBe('comment\n');
  });

  it('creates only the check workflow when the comment workflow already exists', async () => {
    write(CI_COMMENT_WORKFLOW_PATH, 'user-edited\n');
    expect(statuses(await execute({ cwd: tmpDir, initCi: true }))).toEqual([
      [CHECK(), 'created'],
      [COMMENT(), 'exists'],
    ]);
    expect(read(CI_COMMENT_WORKFLOW_PATH)).toBe('user-edited\n');
    expect(read(CI_WORKFLOW_PATH)).toContain('prospec check --strict --json');
  });

  it('is rerun-safe — a second run changes no file and reports both as existing', async () => {
    await execute({ cwd: tmpDir, initCi: true });
    const before = [read(CI_WORKFLOW_PATH), read(CI_COMMENT_WORKFLOW_PATH)];
    expect(statuses(await execute({ cwd: tmpDir, initCi: true }))).toEqual([
      [CHECK(), 'exists'],
      [COMMENT(), 'exists'],
    ]);
    expect([read(CI_WORKFLOW_PATH), read(CI_COMMENT_WORKFLOW_PATH)]).toEqual(before);
  });

  it('leaves the check workflow unwritten when the comment write fails, so a rerun creates both', async () => {
    writeFailure.path = path.resolve(tmpDir, CI_COMMENT_WORKFLOW_PATH);
    await expect(execute({ cwd: tmpDir, initCi: true })).rejects.toThrow('simulated write failure');
    expect(existsSync(path.join(tmpDir, CI_WORKFLOW_PATH))).toBe(false);
    writeFailure.path = undefined;
    expect(statuses(await execute({ cwd: tmpDir, initCi: true }))).toEqual([
      [CHECK(), 'created'],
      [COMMENT(), 'created'],
    ]);
  });

  it('falls back to npx commands for non-pnpm projects', async () => {
    write('.prospec.yaml', 'version: "1.0"\nproject:\n  name: t\n');
    await execute({ cwd: tmpDir, initCi: true });
    const content = read(CI_WORKFLOW_PATH);
    expect(content).toContain('npx prospec check --strict --json');
    expect(content).toContain('npm ci');
    expect(content).not.toContain('pnpm/action-setup');
  });
});

describe('test-provenance gate + --record-tests (REQ-SERVICES-068)', () => {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: tmpDir, stdio: 'pipe', encoding: 'utf-8' });
  const NODE = process.execPath;

  function initGitChange(scale = 'standard', extraMetadata = ''): void {
    git('init', '-q');
    git('config', 'user.email', 'test@test.dev');
    git('config', 'user.name', 'test');
    write('src/lib/x.ts', 'export const a = 1;\n');
    write(
      '.prospec/changes/c1/metadata.yaml',
      `# leading comment must survive the write\nname: c1\ncreated_at: 2026-07-13T09:51:00.000Z\n` +
        `status: implemented\nscale: ${scale}\nunmodelled_key: keep-me\n${extraMetadata}`,
    );
    git('add', '.');
    git('commit', '-q', '-m', 'init');
  }

  const testCheck = (r: Awaited<ReturnType<typeof execute>>) => {
    if (r.kind !== 'report') throw new Error('expected report');
    return r.report.structural.checks.find((c) => c.id === 'test-provenance');
  };

  /** Point the project's test command at a trivial node invocation. */
  function setTestCommand(exitCode: number): void {
    setTestCommandArgv(`${NODE} -e process.exit(${exitCode})`);
  }

  function setTestCommandArgv(command: string): void {
    write(
      '.prospec.yaml',
      [
        'version: "1.0"',
        'project:',
        '  name: t',
        'paths:',
        '  base_dir: prospec',
        'tech_stack:',
        '  language: typescript',
        '  package_manager: pnpm',
        `  test_command: ${command}`,
      ].join('\n'),
    );
  }

  // Native resolution can differ from realpathSync's Windows path spelling.
  describe('check metadata publication outcomes', () => {
    it.each([0, 3])('retains actual completion and provenance after exit %i when claim cleanup fails', async exitCode => {
      initGitChange();
      setTestCommand(exitCode);
      const metadataPath = path.join(tmpDir, '.prospec/changes/c1/metadata.yaml');
      const target = await fs.promises.realpath(metadataPath);
      const rename = fs.promises.rename;
      const remove = fs.promises.rmdir;
      let publications = 0;
      const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
        await rename(from, to);
        if (String(to) === target) publications++;
      });
      const cleanupSpy = vi.spyOn(fs.promises, 'rmdir').mockImplementation(async dir => {
        if (String(dir).endsWith('.metadata.yaml.write-claim') && publications === 2) {
          throw new Error('controlled completion cleanup failure');
        }
        await remove(dir);
      });
      try {
        const error: unknown = await execute({ cwd: tmpDir, recordTests: true }).catch(error => error);
        expect(error).toBeInstanceOf(MetadataWriteError);
        expect(error).toMatchObject({ details: { metadataPath: target, metadata_published: true } });
        expect(publications).toBe(2);
        const { metadata } = readChangeMetadata(metadataPath, 'c1');
        expect(metadata.test_attempt).toMatchObject({ outcome: exitCode === 0 ? 'passed' : 'failed', exit_code: exitCode });
        expect(metadata.test_provenance).toMatchObject({ exit_code: exitCode, attempt_id: metadata.test_attempt?.id });
        expect(fs.existsSync(`${target.replace(/metadata\.yaml$/, '')}.metadata.yaml.write-claim`)).toBe(true);
      } finally { renameSpy.mockRestore(); cleanupSpy.mockRestore(); }
    });

    it('propagates completion rename failure while leaving the running attempt non-passing', async () => {
      initGitChange();
      setTestCommand(0);
      const metadataPath = path.join(tmpDir, '.prospec/changes/c1/metadata.yaml');
      const target = await fs.promises.realpath(metadataPath);
      const rename = fs.promises.rename;
      let publications = 0;
      const spy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
        if (String(to) === target && publications === 1) throw new Error('controlled completion rename failure');
        await rename(from, to);
        if (String(to) === target) publications++;
      });
      try {
        const error: unknown = await execute({ cwd: tmpDir, recordTests: true }).catch(error => error);
        expect(error).toBeInstanceOf(MetadataWriteError);
        expect(error).toMatchObject({ details: { metadata_published: false } });
        expect(publications).toBe(1);
        const { metadata } = readChangeMetadata(metadataPath, 'c1');
        expect(metadata.test_attempt?.outcome).toBe('running');
        expect(metadata.test_provenance).toBeUndefined();
      } finally { spy.mockRestore(); }
    });

    it.each(['before', 'cleanup'] as const)('never starts the suite when running publication has a %s failure', async phase => {
      initGitChange();
      write('suite.cjs', "require('fs').writeFileSync('SUITE_RAN', 'yes');\n");
      setTestCommandArgv(`${NODE} suite.cjs`);
      const metadataPath = path.join(tmpDir, '.prospec/changes/c1/metadata.yaml');
      const target = await fs.promises.realpath(metadataPath);
      const before = readFileSync(metadataPath, 'utf8');
      const rename = fs.promises.rename;
      const remove = fs.promises.rmdir;
      const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
        if (phase === 'before' && String(to) === target) throw new Error('controlled running rename failure');
        await rename(from, to);
      });
      const cleanupSpy = vi.spyOn(fs.promises, 'rmdir').mockImplementation(async dir => {
        if (phase === 'cleanup' && String(dir).endsWith('.metadata.yaml.write-claim')) {
          throw new Error('controlled running cleanup failure');
        }
        await remove(dir);
      });
      try {
        const error: unknown = await execute({ cwd: tmpDir, recordTests: true }).catch(error => error);
        expect(error).toBeInstanceOf(MetadataWriteError);
        expect(error).toMatchObject({ details: { metadata_published: phase === 'cleanup' } });
        expect(existsSync(path.join(tmpDir, 'SUITE_RAN'))).toBe(false);
        const { metadata } = readChangeMetadata(metadataPath, 'c1');
        expect(metadata.test_provenance).toBeUndefined();
        if (phase === 'before') expect(readFileSync(metadataPath, 'utf8')).toBe(before);
        else expect(metadata.test_attempt?.outcome).toBe('running');
      } finally { renameSpy.mockRestore(); cleanupSpy.mockRestore(); }
    });
  });

  it('fails when an implemented change has no recorded test run', async () => {
    initGitChange();
    setTestCommand(0);
    const result = await execute({ cwd: tmpDir });
    expect(testCheck(result)?.status).toBe('fail');
    if (result.kind === 'report') expect(result.hasFail).toBe(true);
  });

  it('--record-tests writes the baseline and clears the gate, preserving comments and unknown keys', async () => {
    initGitChange();
    setTestCommand(0);
    const metadataPath = path.join(tmpDir, '.prospec/changes/c1/metadata.yaml');
    const previous = readChangeMetadata(metadataPath, 'c1');
    previous.doc.set('test_attempt', { id: 'old', outcome: 'passed', extension: 'replace this snapshot' });
    previous.doc.set('test_provenance', { digest: 'old', date: 'old', command: 'old', exit_code: 0, extension: 'replace this snapshot' });
    previous.doc.set('quality_log', [{ skill: 'prospec-escalation', date: 'old', result: 'PASS', warnings: [], accepted: { request_id: 'old', extension: { untouched: true } } }]);
    writeFileSync(metadataPath, previous.doc.toString());
    const rec = await execute({ cwd: tmpDir, recordTests: true });
    expect(rec.kind).toBe('record-tests');
    if (rec.kind !== 'record-tests') return;
    expect(rec).toMatchObject({ change: 'c1', recorded: true, exitCode: 0 });

    const raw = readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf-8');
    expect(raw).toContain('# leading comment must survive the write');
    expect(raw).toContain('unmodelled_key: keep-me');
    expect(raw).toContain('test_provenance:');
    expect(raw).toContain('exit_code: 0');
    const recorded = readChangeMetadata(metadataPath, 'c1').metadata;
    expect(recorded.test_attempt).not.toHaveProperty('extension');
    expect(recorded.test_provenance).not.toHaveProperty('extension');
    expect(recorded.quality_log?.[0]?.accepted).toMatchObject({ extension: { untouched: true } });

    expect(testCheck(await execute({ cwd: tmpDir }))?.status).toBe('pass');
  });

  it('records a failing suite as a fact — the check turns it into the FAIL', async () => {
    initGitChange();
    setTestCommand(3);
    const rec = await execute({ cwd: tmpDir, recordTests: true });
    if (rec.kind !== 'record-tests') throw new Error('expected record-tests');
    expect(rec).toMatchObject({ recorded: true, exitCode: 3 });
    const result = await execute({ cwd: tmpDir });
    expect(testCheck(result)?.status).toBe('fail');
    const finding = (result.kind === 'report' ? result.report.structural.findings : []).find(
      (f) => f.check === 'test-provenance',
    );
    expect(finding?.detail).toContain('failing test run');
  });

  it('rejects assert-old-then-mutate exit zero and does not restore older PASS', async () => {
    initGitChange(); setTestCommand(0); await execute({ cwd: tmpDir, recordTests: true });
    write('mutate.cjs', "const fs=require('fs'); require('assert').match(fs.readFileSync('src/lib/x.ts','utf8'), /a = 1/); fs.writeFileSync('src/lib/x.ts','export const a = 2;');");
    setTestCommandArgv(`${NODE} mutate.cjs`);
    const result = await execute({ cwd: tmpDir, recordTests: true });
    expect(result).toMatchObject({ recorded: false, treeChangedDuringRun: true });
    expect(testCheck(await execute({ cwd: tmpDir }))?.status).toBe('fail');
    const meta = parseYaml<{ test_attempt: { outcome: string } }>(readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf8'));
    expect(meta.test_attempt.outcome).toBe('unprovable');
  });

  it('withholds change success if metadata moves during the suite, even outside the module list', async () => {
    initGitChange('full', 'related_modules: []\n');
    git('branch', 'stable');
    write('attempt.cjs', "require('fs').appendFileSync('.prospec/changes/c1/metadata.yaml','\\n# concurrent edit\\n')");
    setTestCommandArgv(NODE + ' attempt.cjs');
    const config = readFileSync(path.join(tmpDir, '.prospec.yaml'), 'utf8');
    write('.prospec.yaml', config + '\ntest_evidence:\n  scope: change\n  base: refs/heads/stable\n');
    git('add', '.');
    expect(await execute({ cwd: tmpDir, recordTests: true })).toMatchObject({ recorded: false, exitCode: 0 });
    const raw = readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf8');
    expect(raw).toContain('# concurrent edit');
    expect(raw).toContain('outcome: unprovable');
    expect(raw).not.toContain('test_provenance:');
  });

  it('persists running before spawning and refuses an obsolete attempt completion', async () => {
    initGitChange();
    write('attempt.cjs', "const fs=require('fs');const p='.prospec/changes/c1/metadata.yaml';const raw=fs.readFileSync(p,'utf8');require('assert').match(raw,/outcome: running/);fs.writeFileSync(p,raw.replace(/id: [^\\n]+/,'id: newer-attempt'));");
    setTestCommandArgv(`${NODE} attempt.cjs`);
    const result = await execute({ cwd: tmpDir, recordTests: true });
    expect(result).toMatchObject({ recorded: false, reason: expect.stringContaining('superseded') });
    expect(readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf8')).toContain('id: newer-attempt');
  });

  it('keeps a nonzero failure through a later unavailable attempt until certified success', async () => {
    initGitChange(); setTestCommand(0); await execute({ cwd: tmpDir, recordTests: true });
    setTestCommand(1); await execute({ cwd: tmpDir, recordTests: true });
    setTestCommandArgv('missing-prospec-test-executable'); await execute({ cwd: tmpDir, recordTests: true });
    expect(testCheck(await execute({ cwd: tmpDir }))?.status).toBe('fail');
    const meta = parseYaml<{ test_provenance: { exit_code: number } }>(readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf8'));
    expect(meta.test_provenance.exit_code).toBe(1);
    setTestCommand(0); await execute({ cwd: tmpDir, recordTests: true });
    expect(testCheck(await execute({ cwd: tmpDir }))?.status).toBe('pass');
  });

  it('goes stale when code changes after the recorded run', async () => {
    initGitChange();
    setTestCommand(0);
    await execute({ cwd: tmpDir, recordTests: true });
    write('src/lib/x.ts', 'export const a = 2;\n');
    const result = await execute({ cwd: tmpDir });
    expect(testCheck(result)?.status).toBe('fail');
    const finding = (result.kind === 'report' ? result.report.structural.findings : []).find(
      (f) => f.check === 'test-provenance',
    );
    expect(finding?.detail).toContain('stale test run');
  });

  it('skips honestly (no record written) when no test command is configured', async () => {
    initGitChange();
    const rec = await execute({ cwd: tmpDir, recordTests: true });
    if (rec.kind !== 'record-tests') throw new Error('expected record-tests');
    expect(rec.recorded).toBe(false);
    expect(rec.reason).toContain('no test command');
    expect(readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf-8')).not.toContain(
      'test_provenance',
    );
  });

  it('exempts a PROVEN backfill (backfill-draft.md present)', async () => {
    initGitChange('backfill');
    setTestCommand(0);
    write('.prospec/changes/c1/backfill-draft.md', '# draft\n');
    expect(testCheck(await execute({ cwd: tmpDir }))?.status).toBe('pass');
  });

  it('grants no relaxation to an unproven backfill — `scale` alone is hand-editable', async () => {
    initGitChange('backfill');
    setTestCommand(0);
    expect(testCheck(await execute({ cwd: tmpDir }))?.status).toBe('fail');
  });

  it('skips honestly when the project has no resolvable test command', async () => {
    initGitChange();
    // .prospec.yaml declares no test_command and the fixture has no package.json,
    // so the check must SKIP with the fix named — not FAIL a gate it can never pass.
    const result = await execute({ cwd: tmpDir });
    const check = testCheck(result);
    expect(check?.status).toBe('skipped');
    expect(check?.reason).toContain('no test command configured');
    // a skipped check contributes no finding — never a fabricated pass either
    const findings = result.kind === 'report' ? result.report.structural.findings : [];
    expect(findings.filter((f) => f.check === 'test-provenance')).toHaveLength(0);
  });

  it('converges in one run when the suite writes an ignored output', async () => {
    initGitChange();
    // A suite emitting junit.xml / coverage output changes the tree it just ran
    // against; recording the pre-run digest would report "stale" forever.
    write('.gitignore', 'junit.xml\n');
    write('emit.cjs', "require('fs').writeFileSync('junit.xml', String(Date.now()));\n");
    setTestCommandArgv(`${NODE} emit.cjs`);
    const rec = await execute({ cwd: tmpDir, recordTests: true });
    if (rec.kind !== 'record-tests') throw new Error('expected record-tests');
    expect(rec.recorded).toBe(true);
    expect(testCheck(await execute({ cwd: tmpDir }))?.status).toBe('pass');
  });

  // A long suite leaves a wide window; writing back the pre-run snapshot would
  // silently clobber any edit that landed during the run (issue #103).
  it('preserves a metadata edit that lands while the suite is running', async () => {
    initGitChange();
    write(
      'edit-meta.cjs',
      "require('fs').appendFileSync('.prospec/changes/c1/metadata.yaml', 'description: edited-mid-run\\n');\n",
    );
    setTestCommandArgv(`${NODE} edit-meta.cjs`);
    const rec = await execute({ cwd: tmpDir, recordTests: true });
    if (rec.kind !== 'record-tests') throw new Error('expected record-tests');
    expect(rec.recorded).toBe(true);
    const raw = readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf-8');
    expect(raw).toContain('description: edited-mid-run');
    expect(raw).toContain('test_provenance:');
  });

  it('records nothing when metadata stops validating during the run — the stale snapshot must not resurrect', async () => {
    initGitChange();
    write(
      'corrupt-meta.cjs',
      "require('fs').writeFileSync('.prospec/changes/c1/metadata.yaml', 'name: [unclosed\\n');\n",
    );
    setTestCommandArgv(`${NODE} corrupt-meta.cjs`);
    const rec = await execute({ cwd: tmpDir, recordTests: true });
    if (rec.kind !== 'record-tests') throw new Error('expected record-tests');
    expect(rec.recorded).toBe(false);
    expect(rec.reason).toContain('no longer validates');
    // the corrupted content is still there — untouched, not overwritten
    const raw = readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf-8');
    expect(raw).toBe('name: [unclosed\n');
  });

  // A null digest inside a real repo is a capture failure, not "not a git
  // repository" — the wrong reason sends the developer to the wrong fix (#103).
  it.skipIf(process.platform === 'win32')('names an unreadable input honestly inside a Git repository', async () => {
    git('init', '-q'); // unborn HEAD: work tree yes, `git diff HEAD` fails
    write(
      '.prospec/changes/c1/metadata.yaml',
      'name: c1\ncreated_at: 2026-07-13T09:51:00.000Z\nstatus: implemented\nscale: standard\n',
    );
    setTestCommand(0);
    write('blocked.txt', 'input');
    git('add', 'blocked.txt');
    chmodSync(path.join(tmpDir, 'blocked.txt'), 0);
    const rec = await execute({ cwd: tmpDir, recordTests: true });
    if (rec.kind !== 'record-tests') throw new Error('expected record-tests');
    expect(rec.recorded).toBe(false);
    expect(rec.reason).toContain('EACCES');
    expect(rec.reason).not.toContain('not a git repository');
  });

  // A killed run is reported as whatever the platform can actually observe — asserted
  // per platform rather than as one cross-platform rule, because a single assertion here
  // encoded a POSIX premise and stayed green until CI first ran on Windows.
  it('reports a killed run as the platform actually ends it', async () => {
    initGitChange();
    setTestCommandArgv(`${NODE} -e process.kill(process.pid,'SIGTERM')`);
    const rec = await execute({ cwd: tmpDir, recordTests: true });
    if (rec.kind !== 'record-tests') throw new Error('expected record-tests');
    const metadata = (): string =>
      readFileSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'), 'utf-8');
    if (process.platform === 'win32') {
      // Windows carries no signal in the wait status: libuv synthesizes one from an
      // `exit_signal` it sets only for a kill issued through `uv_process_kill`, and this
      // fixture kills ITSELF, so none is reported. `TerminateProcess` ends the child with
      // exit code 1 — indistinguishable from a suite that failed on its own, so recording
      // it is the honest outcome: fail-closed, never silently absent. Asserted as non-zero
      // rather than as 1, which is libuv's own choice of exit code.
      expect(rec.recorded).toBe(true);
      expect(rec.exitCode).not.toBe(0);
      expect(metadata()).toContain('test_provenance');
      return;
    }
    // POSIX: the terminating signal leaves no exit code, so nothing is recorded.
    expect(rec.recorded).toBe(false);
    expect(rec.reason).toContain('SIGTERM');
    expect(metadata()).not.toContain('test_provenance');
  });

  it('never spawns the suite on the pure check path (read-only)', async () => {
    initGitChange();
    write('spy.cjs', "require('fs').writeFileSync('SUITE_RAN', 'x');\n");
    setTestCommandArgv(`${NODE} spy.cjs`);
    await execute({ cwd: tmpDir });
    expect(existsSync(path.join(tmpDir, 'SUITE_RAN'))).toBe(false);
  });

  it('leaves no record when metadata.yaml is absent, without running the suite', async () => {
    initGitChange();
    write('spy2.cjs', "require('fs').writeFileSync('SUITE_RAN2', 'x');\n");
    setTestCommandArgv(`${NODE} spy2.cjs`);
    rmSync(path.join(tmpDir, '.prospec/changes/c1/metadata.yaml'));
    const rec = await execute({ cwd: tmpDir, recordTests: true });
    if (rec.kind !== 'record-tests') throw new Error('expected record-tests');
    expect(rec.recorded).toBe(false);
    expect(rec.reason).toContain('metadata.yaml not found');
    expect(existsSync(path.join(tmpDir, 'SUITE_RAN2'))).toBe(false);
  });

  describe('--scoped (REQ-SERVICES-133)', () => {
    const metadataPath = () => path.join(tmpDir, '.prospec/changes/c1/metadata.yaml');
    const meta = () => parseYaml<{ test_attempt: Record<string, unknown>; test_provenance?: Record<string, unknown> }>(readFileSync(metadataPath(), 'utf8'));
    /** Full command exits `full`; the scoped command writes a marker and exits `scoped`. */
    function setCommands(full: number, scoped: number): void {
      write('scoped.cjs', `require('fs').writeFileSync('SCOPED_RAN', 'x'); process.exit(${scoped});\n`);
      write('.prospec.yaml', [
        'version: "1.0"', 'project:', '  name: t', 'paths:', '  base_dir: prospec',
        'tech_stack:', '  language: typescript', `  test_command: ${NODE} -e process.exit(${full})`,
        'test_evidence:', `  scoped_command: ${NODE} scoped.cjs`,
      ].join('\n'));
    }

    it('refuses before any queue turn or write when the key is not configured', async () => {
      initGitChange(); setTestCommand(0);
      const before = readFileSync(metadataPath(), 'utf8');
      const rec = await execute({ cwd: tmpDir, recordTests: true, scoped: true });
      expect(rec).toMatchObject({ kind: 'record-tests', recorded: false, tier: 'scoped', reason: expect.stringContaining('test_evidence.scoped_command') });
      expect(readFileSync(metadataPath(), 'utf8')).toBe(before);
    });

    it('refuses --scoped without --record-tests', async () => {
      initGitChange();
      await expect(execute({ cwd: tmpDir, scoped: true })).rejects.toThrow(/--scoped has no effect without --record-tests/);
    });

    it('runs the scoped command and writes tier: scoped on the attempt and its provenance', async () => {
      initGitChange(); setCommands(0, 0);
      const rec = await execute({ cwd: tmpDir, recordTests: true, scoped: true });
      expect(rec).toMatchObject({ recorded: true, exitCode: 0, tier: 'scoped' });
      expect(existsSync(path.join(tmpDir, 'SCOPED_RAN'))).toBe(true);
      const { test_attempt, test_provenance } = meta();
      expect(test_attempt).toMatchObject({ outcome: 'passed', tier: 'scoped', command: expect.stringContaining('scoped.cjs') });
      expect(test_provenance).toMatchObject({ tier: 'scoped', exit_code: 0, attempt_id: test_attempt.id });
    });

    it('records the running attempt with its tier before the suite starts', async () => {
      initGitChange(); setCommands(0, 0);
      write('scoped.cjs', "require('assert').match(require('fs').readFileSync('.prospec/changes/c1/metadata.yaml','utf8'), /tier: scoped[\\s\\S]*outcome: running|outcome: running[\\s\\S]*tier: scoped/);\n");
      const rec = await execute({ cwd: tmpDir, recordTests: true, scoped: true });
      expect(rec).toMatchObject({ recorded: true, exitCode: 0 });
    });

    it.each([
      ['exclude_knowledge: false', 'no longer configured'],
      [undefined, 'test command unavailable'],
    ])('a scoped key removed while queued records nothing — never a full run labelled scoped (%s)', async (policy, refusal) => {
      const configured = (scoped: boolean) => write('.prospec.yaml', [
        'version: "1.0"', 'project:', '  name: t', 'paths:', '  base_dir: prospec',
        'tech_stack:', '  language: typescript', `  test_command: ${NODE} -e process.exit(0)`,
        ...(policy || scoped ? ['test_evidence:'] : []), ...(policy ? [`  ${policy}`] : []),
        ...(scoped ? [`  scoped_command: ${NODE} scoped.cjs`] : []),
      ].join('\n'));
      initGitChange(); setCommands(0, 0); configured(true);
      const before = meta().test_provenance;
      afterConfigRead.once = () => configured(false);
      const rec = await execute({ cwd: tmpDir, recordTests: true, scoped: true });
      expect(rec).toMatchObject({ recorded: false, tier: 'scoped', reason: expect.stringContaining('test_evidence.scoped_command') });
      expect(meta().test_attempt).toMatchObject({ outcome: 'unavailable', tier: 'scoped' });
      expect(meta().test_attempt).not.toHaveProperty('command');
      expect(meta().test_provenance).toEqual(before);
      // …and that attempt never buys review merge the no-command exemption (review R2-1).
      const review = await assessCurrentTestEvidence(tmpDir, 'c1', REVIEW_MERGE_TEST_EVIDENCE_POLICY);
      expect(review.decision).toMatchObject({ verdict: 'refuse', reason: expect.stringContaining(refusal) });
    });

    it('a failing scoped run is a durable failure carrying its tier', async () => {
      initGitChange(); setCommands(0, 4);
      await execute({ cwd: tmpDir, recordTests: true, scoped: true });
      expect(meta().test_provenance).toMatchObject({ tier: 'scoped', exit_code: 4 });
      expect(testCheck(await execute({ cwd: tmpDir }))?.status).toBe('fail');
    });

    it('a green scoped run replaces a durable full failure; the drift check still demands a full run', async () => {
      initGitChange(); setCommands(1, 0);
      await execute({ cwd: tmpDir, recordTests: true });
      expect(meta().test_provenance).toMatchObject({ exit_code: 1 });
      await execute({ cwd: tmpDir, recordTests: true, scoped: true });
      expect(meta().test_provenance).toMatchObject({ exit_code: 0, tier: 'scoped' });
      const result = await execute({ cwd: tmpDir });
      expect(testCheck(result)?.status).toBe('fail');
      const finding = (result.kind === 'report' ? result.report.structural.findings : []).find((f) => f.check === 'test-provenance');
      expect(finding?.detail).toMatch(/scoped test run .* requires a full run/);
    });

    it('a later full run writes no tier on either node and certifies again', async () => {
      initGitChange(); setCommands(0, 0);
      await execute({ cwd: tmpDir, recordTests: true, scoped: true });
      const rec = await execute({ cwd: tmpDir, recordTests: true });
      expect(rec).not.toHaveProperty('tier');
      expect(meta().test_attempt).not.toHaveProperty('tier');
      expect(meta().test_provenance).not.toHaveProperty('tier');
      expect(testCheck(await execute({ cwd: tmpDir }))?.status).toBe('pass');
    });
  });
});

describe('check.service artifact-language wiring (REQ-SERVICES-074)', () => {
  const withLanguage = (language: string): void => {
    write(
      '.prospec.yaml',
      [
        'version: "1.0"',
        'project:',
        '  name: t',
        'paths:',
        '  base_dir: prospec',
        'knowledge:',
        '  base_path: prospec/ai-knowledge',
        `artifact_language: ${language}`,
      ].join('\n'),
    );
  };

  it('composes the REAL resolved language scope with the collector', async () => {
    // The only test that proves the scan set comes from resolveLanguageScope.
    // Without it, replacing the resolver call with a literal `{nativePaths: []}`
    // reduces the check to a permanent no-op with every other test still green.
    withLanguage('Traditional Chinese (Taiwan)');
    write('.prospec/changes/demo/proposal.md', 'English only prose, no native script.\n');
    write('prospec/specs/_archived-history/2026-01-01-demo.md', '這份帶有中文。\n');

    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    const check = result.report.structural.checks.find((c) => c.id === 'artifact-language');
    expect(check?.status).toBe('warn');
    const findings = result.report.structural.findings.filter(
      (f) => f.check === 'artifact-language',
    );
    // Both scope entries were walked: the English one is reported, the file
    // carrying the script is not — a hardcoded empty scope reports neither.
    expect(findings.map((f) => f.source_path)).toEqual(['.prospec/changes/demo/proposal.md']);
    expect(findings[0]!.severity).toBe('warn');
  });

  // REQ-SERVICES-106: the language-policy-drift collector is wired from the SAME
  // resolved scope and compared against the rule init would seed today.
  it('compares the Constitution against the rule rendered for the resolved scope (language-policy-drift)', async () => {
    withLanguage('Traditional Chinese (Taiwan)');
    const config = {
      project: { name: 't' },
      paths: { base_dir: 'prospec' },
      knowledge: { base_path: 'prospec/ai-knowledge' },
      artifact_language: 'Traditional Chinese (Taiwan)',
    } as ProspecConfig;
    const expected = languagePolicyRule(resolveLanguageScope(config, tmpDir)).description;
    write(
      'prospec/CONSTITUTION.md',
      `# C\n\n## Principles\n\n### [MUST] Language Policy\n\n**Description**: ${expected}\n\n**Rationale**: r.\n\n---\n`,
    );

    const inSync = await execute({ cwd: tmpDir });
    if (inSync.kind !== 'report') throw new Error('expected report');
    expect(inSync.report.structural.checks.map((c) => c.id)).toContain('language-policy-drift');
    expect(inSync.report.structural.checks.find((c) => c.id === 'language-policy-drift')?.status).toBe('pass');

    // Change the trust-zone language under the same Constitution: the expected
    // Description changes with the scope, so the unchanged file is now diverged.
    write(
      '.prospec.yaml',
      [
        'project:',
        '  name: t',
        'paths:',
        '  base_dir: prospec',
        'knowledge:',
        '  base_path: prospec/ai-knowledge',
        'artifact_language: Traditional Chinese (Taiwan)',
        'trust_zone_language: Traditional Chinese (Taiwan)',
      ].join('\n'),
    );
    const diverged = await execute({ cwd: tmpDir });
    if (diverged.kind !== 'report') throw new Error('expected report');
    expect(diverged.report.structural.checks.find((c) => c.id === 'language-policy-drift')?.status).toBe('warn');
    const findings = diverged.report.structural.findings.filter((f) => f.check === 'language-policy-drift');
    expect(findings.map((f) => f.source_path)).toEqual(['prospec/CONSTITUTION.md']);
    expect(findings[0]!.detail).toContain('trust zone: Traditional Chinese (Taiwan)');
  });

  it('never scans the gitignored archive copy, though the resolved scope names it', async () => {
    withLanguage('Traditional Chinese (Taiwan)');
    write('.prospec/archive/2026-01-01-old/summary.md', 'English only prose.\n');
    write('.prospec/changes/demo/plan.md', '中文計畫。\n');

    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    expect(
      result.report.structural.findings.filter((f) => f.check === 'artifact-language'),
    ).toEqual([]);
  });

  it('skips honestly for a Latin-script artifact language, never a vacuous pass', async () => {
    withLanguage('Spanish');
    write('.prospec/changes/demo/proposal.md', 'Prosa en espanol sin escritura detectable.\n');

    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    const check = result.report.structural.checks.find((c) => c.id === 'artifact-language');
    expect(check?.status).toBe('skipped');
    expect(check?.reason).toContain('not in the script table');
  });

  it('survives a dangling symlink instead of taking every other check down', async () => {
    // A dangling symlink used to throw ENOENT straight out of the collector,
    // killing the whole run — 13 unrelated verdicts lost to one bad link.
    withLanguage('Traditional Chinese (Taiwan)');
    write('.prospec/changes/demo/proposal.md', '中文提案。\n');
    symlinkSync(
      path.join(tmpDir, '.prospec/changes/demo/missing-target.md'),
      path.join(tmpDir, '.prospec/changes/demo/dangling.md'),
    );

    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    expect(result.report.structural.checks).toHaveLength(DRIFT_CHECK_IDS.length);
  });

  it('survives an UNREADABLE directory — the scanner raises, the collector must not', async () => {
    // Distinct from the dangling link above, which is readable-as-absent. This
    // is the case the first fix missed: `scanDirSync` re-raises EACCES as
    // ScanError, so swapping the raw walk for it only changed which exception
    // killed the run.
    withLanguage('Traditional Chinese (Taiwan)');
    write('.prospec/changes/demo/proposal.md', '中文提案。\n');
    const locked = path.join(tmpDir, '.prospec/changes/demo/locked');
    mkdirSync(locked, { recursive: true });
    writeFileSync(path.join(locked, 'x.md'), 'English only.\n');
    chmodSync(locked, 0o000);
    try {
      const result = await execute({ cwd: tmpDir });
      if (result.kind !== 'report') throw new Error('expected report');
      expect(result.report.structural.checks).toHaveLength(DRIFT_CHECK_IDS.length);
    } finally {
      chmodSync(locked, 0o755);
    }
  });

  it('refuses a base_dir that escapes the project at config validation', async () => {
    write(
      '.prospec.yaml',
      [
        'version: "1.0"',
        'project:',
        '  name: t',
        'paths:',
        '  base_dir: ../outside',
        'artifact_language: Traditional Chinese (Taiwan)',
      ].join('\n'),
    );
    await expect(execute({ cwd: tmpDir })).rejects.toThrow(/paths\.base_dir: must be a single directory name/);
  });

  // chmod(0o000) does not remove read access on Windows, so this fixture cannot
  // be constructed there — the file stays readable, the scan succeeds, and the
  // check honestly reports `warn` for the English-only prose it did read. The
  // collector's other three unread paths (escaping root, symlink out of tree,
  // scanner throw) are exercised cross-platform elsewhere; only the
  // unreadable-file condition is POSIX-only to set up.
  it.skipIf(process.platform === 'win32')('reports UNCHECKED when an in-scope file cannot be read', async () => {
    write(
      '.prospec.yaml',
      [
        'version: "1.0"',
        'project:',
        '  name: t',
        'paths:',
        '  base_dir: prospec',
        'artifact_language: Traditional Chinese (Taiwan)',
      ].join('\n'),
    );
    write('.prospec/changes/demo/proposal.md', '中文提案。\n');
    const locked = path.join(tmpDir, '.prospec/changes/demo/locked.md');
    writeFileSync(locked, 'English only.\n');
    chmodSync(locked, 0o000);
    try {
      const result = await execute({ cwd: tmpDir });
      if (result.kind !== 'report') throw new Error('expected report');
      const check = result.report.structural.checks.find((c) => c.id === 'artifact-language');
      expect(check?.status).toBe('skipped');
      expect(check?.reason).toContain('locked.md');
    } finally {
      chmodSync(locked, 0o644);
    }
  });

  it('survives a scope prefix that resolves to a FILE, not a directory', async () => {
    // `existsContained` returns true for a file, so the root guard does not stop
    // this one — only the try/catch does.
    withLanguage('Traditional Chinese (Taiwan)');
    mkdirSync(path.join(tmpDir, 'prospec/specs'), { recursive: true });
    writeFileSync(path.join(tmpDir, 'prospec/specs/_archived-history'), 'not a directory\n');
    write('.prospec/changes/demo/proposal.md', '中文提案。\n');

    const result = await execute({ cwd: tmpDir });
    if (result.kind !== 'report') throw new Error('expected report');
    expect(result.report.structural.checks).toHaveLength(DRIFT_CHECK_IDS.length);
    // …and the not-a-directory root is reported unchecked, not clean
    const check = result.report.structural.checks.find((c) => c.id === 'artifact-language');
    expect(check?.status).toBe('skipped');
  });
});

describe('check.service artifact-language honesty (REQ-LIB-037)', () => {
  // Same POSIX-only precondition as the unreadable-file case above: on Windows
  // chmod cannot revoke read access on a directory, so the scan succeeds.
  it.skipIf(process.platform === 'win32')('reports UNCHECKED, not clean, when a scope root cannot be scanned', async () => {
    // Three rounds of this defect: throw an fs error, throw a ScanError, then
    // silently report clean. A vacuous pass is the worst of the three — it says
    // "verified" about a file nothing opened.
    write(
      '.prospec.yaml',
      [
        'version: "1.0"',
        'project:',
        '  name: t',
        'paths:',
        '  base_dir: prospec',
        'artifact_language: Traditional Chinese (Taiwan)',
      ].join('\n'),
    );
    const locked = path.join(tmpDir, '.prospec/changes/demo/locked');
    mkdirSync(locked, { recursive: true });
    writeFileSync(path.join(locked, 'violating.md'), 'English only prose.\n');
    chmodSync(locked, 0o000);
    try {
      const result = await execute({ cwd: tmpDir });
      if (result.kind !== 'report') throw new Error('expected report');
      const check = result.report.structural.checks.find((c) => c.id === 'artifact-language');
      expect(check?.status).toBe('skipped');
      expect(check?.reason).toContain('could not read');
      expect(check?.reason).toContain('rather than clean');
    } finally {
      chmodSync(locked, 0o755);
    }
  });
});

it('projects the shared versioned assessment through ordinary check', async () => {
  const result = await execute({ cwd: tmpDir });
  expect(result.kind).toBe('report');
  if (result.kind === 'report') expect(result.report.snapshot).toMatchObject({ fingerprint_version: 'snapshot-v2', scope: 'repository-inputs-v2' });
});
