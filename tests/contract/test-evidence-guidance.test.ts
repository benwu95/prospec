import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { hasUnclosedFence, withoutFencedBlocks } from '../../src/lib/markdown-fences.js';
import { renderTemplate } from '../../src/lib/template.js';
import { TestEvidenceReuseSchema } from '../../src/types/change.js';

function section(content: string, heading: string): string {
  const lines = content.split('\n');
  const probe = hasUnclosedFence(lines) ? lines : withoutFencedBlocks(lines);
  const start = probe.indexOf(heading);
  expect(start, heading).toBeGreaterThanOrEqual(0);
  const end = probe.findIndex((line, index) => index > start && /^#{1,4} /.test(line));
  const result = lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
  expect(result).not.toBe('');
  return result;
}

function assertWorkflow(content: string): void {
  const body = section(content, '### Step 0: Record the test run (before reading the report)');
  const [paths, execution] = body.split('**Execution and refresh**');
  expect(execution).toBeDefined();
  const steps = [...paths!.matchAll(/^\d+\. \*\*([^*]+)\*\*([^]*?)(?=^\d+\. |$(?![^]))/gm)];
  expect(steps.map(match => match[1])).toEqual(['Default', 'Opt-in assessment']);
  expect(paths).toContain('Choose exactly one path');
  expect(steps[0]![2]).toMatch(/Unless `test_evidence\.exclude_knowledge: true` or `test_evidence\.scope: change`, execute below/);
  expect(steps[1]![2]).toMatch(/prospec check --json[^]*prospec-report\.json[^]*structural\.checks\[\][^]*subjects[^]*test_evidence\[<name>\]/);
  expect(steps[1]![2]).toMatch(/only when[^]*enumerated[^]*certified/);
  expect(steps[1]![2]).toMatch(/Otherwise execute below/);
  expect(steps[1]![2]).toContain('skipped or exempt');
  expect(steps[1]![2]).toMatch(/certified .+full-suite.+scope.+5\/5/);
  expect(execution).toMatch(/full verification context, Knowledge checks, document review and pre-merge CI/);
  expect(paths).not.toContain('--record-tests');
  expect(body.match(/prospec check --record-tests --change <name>/g)).toHaveLength(1);
  expect(execution).toMatch(/For default or uncertified opt-in[^]*run `prospec check --record-tests --change <name>` once[^]*re-run `prospec check --json` and re-read/);
  expect(execution).not.toMatch(/If certification is missing[^]*re-run/);

}

function assertMetadataIdentity(content: string): void {
  const body = section(content, '### Opt-in test identity');
  const yaml = body.match(/```yaml\n([^]*?)\n```/);
  expect(yaml).not.toBeNull();
  expect(parse(yaml![1]!)).toEqual({ fingerprint_version: 'test-inputs-v1', scope: 'repository-inputs-without-knowledge-v1', test_policy: { version: 1, excluded_path: 'prospec/ai-knowledge' } });
  expect(body).toMatch(/test_attempt[^]*test_provenance/);
  expect(body).toMatch(/`test_evidence\.scope: change`[^]*`change-review-v1`[^]*`change-test-v1`[^]*`change-inputs-v1`[^]*`scope_digest`[^]*`test_policy: \{version: 2, scope_digest: <same digest>\}`/);
  expect([...body.matchAll(/`test_evidence\.([^`]+)`/g)].map(match => match[1])).toEqual([
    'exclude_knowledge: true', 'scope: change',
  ]);
}

function assertReportExample(content: string): void {
  const body = section(content, '## `test_evidence` — optional certified reuse diagnostics');
  const runs = [...body.matchAll(/```json\n([^]*?)\n```/g)].map(example => JSON.parse(example[1]!));
  expect(runs.map(run => run.test_policy)).toEqual([
    { version: 1, excluded_path: 'prospec/ai-knowledge' },
    { version: 2, scope_digest: expect.stringMatching(/^[a-f0-9]{64}$/) },
  ]);
  for (const run of runs) {
    expect(Object.keys(run).sort()).toEqual(Object.keys(TestEvidenceReuseSchema.shape).sort());
    expect(TestEvidenceReuseSchema.safeParse(run).success).toBe(true);
  }
  expect(body).toMatch(/Require the target in `test-provenance`'s `subjects`/);
  expect(body).toMatch(/Missing\/skipped\/exempt\/unenumerated[^]*never certifies/);
}

describe('Opt-in test evidence guidance', () => {
  it('renders ordered default, certified opt-in, and fallback paths after the entry gate', () => {
    const text = renderTemplate('skills/prospec-verify.hbs', {});
    assertWorkflow(text);
    expect(text.indexOf('## Entry Gate')).toBeLessThan(text.indexOf('### Step 0:'));
    expect(text.indexOf('## Entry Gate')).toBeGreaterThanOrEqual(0);
    const missingCertification = text.replace(' and has certified `test_evidence[<name>]`', '');
    expect(missingCertification).not.toBe(text);
    expect(() => assertWorkflow(missingCertification)).toThrow();
    for (const [before, after] of [
      [' or `test_evidence.scope: change`', ''],
      ['full-suite', 'partial'],
      ['full verification context, Knowledge checks', 'Knowledge checks'],
      ['For default or uncertified opt-in', 'For uncertified opt-in'],
      ['Choose exactly one path', 'Follow these steps'],
      ['**re-run `prospec check --json` and re-read the report**', 'continue'],
      ['execute below.', 'run `prospec check --record-tests --change <name>` and execute below.'],
    ]) {
      const mutant = text.replace(before!, after!);
      expect(mutant).not.toBe(text);
      expect(() => assertWorkflow(mutant)).toThrow();
    }
  });

  it('ships disabled configuration and an explicit versioned metadata example', () => {
    const example = parse(renderTemplate('references/config-example.yaml.hbs', {}));
    expect(example.test_evidence).toEqual({ exclude_knowledge: false, scoped_command: expect.any(String), reuse_full_run: false });
    const initial = parse(renderTemplate('init/prospec.yaml.hbs', { project_name: 'example', base_dir: 'prospec' }));
    expect(initial.test_evidence).toBeUndefined();
    const metadata = renderTemplate('skills/references/metadata-format.hbs', {});
    assertMetadataIdentity(metadata);
    const withoutVersion = metadata.replace('  version: 1\n', '');
    expect(withoutVersion).not.toBe(metadata);
    expect(() => assertMetadataIdentity(withoutVersion)).toThrow();
    const wrongPolicy = metadata.replace('version: 2, scope_digest:', 'version: 1, scope_digest:');
    expect(wrongPolicy).not.toBe(metadata);
    expect(() => assertMetadataIdentity(wrongPolicy)).toThrow();
  });

  it('certifies only enumerated targets with a schema-valid original-run payload', () => {
    const report = renderTemplate('skills/references/drift-report-format.hbs', {});
    assertReportExample(report);
    for (const [before, after] of [
      ['"exit_code": 0', '"exit_code": 1'],
      ['"scope_digest"', '"excluded_path"'],
      ["Require the target in `test-provenance`'s `subjects` too.", ''],
    ]) {
      const mutant = report.replace(before!, after!);
      expect(mutant).not.toBe(report);
      expect(() => assertReportExample(mutant)).toThrow();
    }
  });

  it.each(['init/prospec.yaml.hbs', 'references/config-example.yaml.hbs'])('ships a disabled, complete change example in %s', template => {
    const text = renderTemplate(template, { project_name: 'example', base_dir: 'prospec' });
    const assertConfig = (yaml: string) => {
      const block = yaml.match(/^#? ?test_evidence:\n((?:.+\n)+)/m);
      expect(block).not.toBeNull();
      expect(parse(block![1]!.replace(/^# {3}|^ {2}# /gm, '  '))).toEqual({
        ...(template.startsWith('references/') ? { scoped_command: 'node --test test/unit', reuse_full_run: false } : {}),
        exclude_knowledge: false, scope: 'change', base: 'refs/remotes/origin/main', dependencies: ['package.json'], reuse_after_merge: false,
      });
    };
    assertConfig(text);
    const mutant = text.replace('refs/remotes/origin/main', 'main');
    expect(mutant).not.toBe(text);
    expect(() => assertConfig(mutant)).toThrow();
  });

  it.each(['src/templates/init/status-lifecycle.md.hbs', 'prospec/ai-knowledge/_status-lifecycle.md'])('separates the three policies in %s', file => {
    const lifecycle = readFileSync(file, 'utf8');
    const gates = section(lifecycle, '## Gates (why some transitions are conditional)');
    expect(gates).not.toMatch(/whole-tree digest|sibling's code edit still stales/i);
    const body = section(lifecycle, '## Provenance audit scope');
    const assertScope = (text: string) => {
      expect(text).toMatch(/Default[^]*`snapshot-v2`[^]*amend preserves evidence when scope and effective inputs remain provably unchanged/);
      expect(text).toMatch(/Clean Git state proves no prior review[^]*revalidate/i);
      expect(text).toMatch(/`test_evidence\.exclude_knowledge: true`[^]*review and verification-context snapshots still include Knowledge/);
      expect(text).toMatch(/`test_evidence\.scope: change`[^]*unique merge base[^]*shared working-tree diff[^]*`related_modules`[^]*`dependencies`[^]*undeclared inputs[^]*full verification context[^]*pre-merge CI/);
      expect([...text.matchAll(/`test_evidence\.([a-z_]+):/g)].map(match => match[1])).toEqual([
        'exclude_knowledge', 'reuse_full_run', 'scope', 'reuse_after_merge',
      ]);
      expect(text).toMatch(/test_evidence\.reuse_after_merge: true[^]*before recording[^]*archive[^]*--merged <name>=<full-oid>[^]*independently[^]*ordinary/);
    };
    assertScope(body);
    for (const clause of ['scope and ', 'shared working-tree diff', 'full verification context', 'undeclared inputs', '--merged']) {
      const mutant = body.replace(clause, '');
      expect(mutant).not.toBe(body);
      expect(() => assertScope(mutant)).toThrow();
    }
  });

  it.each([
    ['project-test-runner', '## Test Evidence Policy'],
    ['verify-backfill', '## 4. Final Knowledge Preparation & Commit Confirmation'],
    ['cascade-protocol', '## Tastemaker Presentation & Human Gate'],
  ])('requires certified reuse for all policies in %s', (template, heading) => {
    const body = section(renderTemplate(`skills/references/${template}.hbs`, {}), heading);
    const guidance = /full-run reuse, Knowledge exclusion or change scope[^.]*certified full-suite[^.]*full verification context[^.]*Knowledge checks[^.]*pre-merge CI/;
    expect(body).toMatch(guidance);
    for (const clause of ['full-run reuse, ', ' or change scope', 'certified full-suite', 'full verification context']) {
      const mutant = body.replace(clause, '');
      expect(mutant).not.toBe(body);
      expect(mutant).not.toMatch(guidance);
    }
  });

  it.each(['docs/reference/cli-reference.md', 'docs/reference/cli-reference.zh-TW.md'])('keeps the public policy in the evidence section of %s', file => {
    const text = readFileSync(file, 'utf8');
    const heading = file.endsWith('zh-TW.md') ? '#### 審查與測試證據' : '#### Review and test evidence';
    const body = section(text, heading);
    const keys = [...body.matchAll(/`(test_evidence\.exclude_knowledge|test-inputs-v1|repository-inputs-without-knowledge-v1)`/g)].map(m => m[1]);
    expect(new Set(keys)).toEqual(new Set(['test_evidence.exclude_knowledge', 'test-inputs-v1', 'repository-inputs-without-knowledge-v1']));
    const scope = /`test_evidence\.scope: change`[^]*`change-review-v1`[^]*`change-test-v1`[^]*`change-inputs-v1`[^]*`scope_digest`[^]*`status`[^]*`verify`[^]*`archive`/;
    expect(body).toMatch(scope);
    const mutant = body.replace('`scope_digest`', '');
    expect(mutant).not.toBe(body);
    expect(mutant).not.toMatch(scope);
    expect(body).toContain('--record-tests');
    expect(body).toContain('CI');
    expect(body).toMatch(/test_evidence\.reuse_after_merge: true[^]*--merged <name>=<full-oid>/);
    const named = text.split('- **`prospec archive <name...>')[1]?.split('\n- **')[0];
    expect(named).toMatch(/--merged <name>=<full-oid>[^]*prospec archive a b --dry-run --merged a=<oid-a> --merged b=<oid-b>[^]*prospec archive a b --merged a=<oid-a> --merged b=<oid-b>/);
  });
});
