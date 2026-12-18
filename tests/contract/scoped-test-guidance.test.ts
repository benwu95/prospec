import { describe, expect, it } from 'vitest';
import Handlebars from 'handlebars';
import { readTemplateSource, renderTemplate } from '../../src/lib/template.js';
import { planningVerifierContext } from '../../src/services/agent-sync.service.js';

// REQ-TEMPLATES-283: the scoped review-round guidance renders only where the
// project configured `test_evidence.scoped_command`; unset, every template
// renders exactly as it did before this change.
const TEMPLATES = [
  'skills/prospec-review.hbs',
  'skills/prospec-verify.hbs',
  'skills/references/project-test-runner.hbs',
] as const;
const BLOCK = /^\{\{#if scoped_test_command\}\}\n[\s\S]*?^\{\{\/if\}\}\n/gm;
const context = (scoped: boolean) => ({ ...planningVerifierContext(), scoped_test_command: scoped });

function section(content: string, heading: string): string {
  const lines = content.split('\n');
  const start = lines.findIndex((line) => line.startsWith(heading));
  expect(start, `missing ${heading}`).toBeGreaterThanOrEqual(0);
  const depth = heading.match(/^#+/)![0].length;
  const end = lines.findIndex((line, i) => i > start && new RegExp(`^#{1,${depth}} `).test(line));
  const body = lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
  expect(body, `empty ${heading}`).not.toBe('');
  return body;
}

describe('scoped test guidance rendering (REQ-TEMPLATES-283)', () => {
  it.each(TEMPLATES)('%s: each scoped block is standalone, and unset renders as the template without it', (template) => {
    const source = readTemplateSource(template);
    const blocks = source.match(BLOCK) ?? [];
    expect(blocks).toHaveLength(1);
    // Every scoped reference sits inside its block — nothing leaks into the default rendering.
    expect(source.replace(BLOCK, '')).not.toMatch(/scoped_test_command|--scoped/);
    const unset = renderTemplate(template, context(false));
    const baseline = Handlebars.compile(source.replace(BLOCK, ''), { noEscape: true })(context(false));
    expect(unset).toBe(baseline);
    expect(unset).not.toContain('--scoped');
  });

  it('review names --scoped for fix rounds inside its fix-loop step only when configured', () => {
    const set = renderTemplate('skills/prospec-review.hbs', context(true));
    const fixStep = set.split('\n').findIndex((line) => line.startsWith('3. Apply only local drop-in fixes'));
    const scopedLine = set.split('\n').findIndex((line) => line.includes('prospec check --record-tests --scoped --change <name>'));
    expect(fixStep).toBeGreaterThanOrEqual(0);
    // Nested under step 3, before step 4.
    const nextStep = set.split('\n').findIndex((line, i) => i > fixStep && line.startsWith('4. '));
    expect(scopedLine).toBeGreaterThan(fixStep);
    expect(scopedLine).toBeLessThan(nextStep);
    expect(set.split('\n')[scopedLine]).toMatch(/^ {3}- \*\*Scoped fix-round runs\*\*.*implement and verify still require a full run/);
  });

  it('the test-runner reference scopes --scoped to review fix rounds and keeps the full run for implement and verify', () => {
    const body = section(renderTemplate('skills/references/project-test-runner.hbs', context(true)), '## Scoped Review Runs');
    expect(body).toMatch(/In review fix rounds only/);
    expect(body).toMatch(/Implement's final record and verify stay full runs/);
    expect(body).toMatch(/re-run the same `--scoped` command/);
  });

  it('review-format points its per-fix suite run at the scoped run only when configured (review R1-1)', () => {
    const template = 'skills/references/review-format.hbs';
    const source = readTemplateSource(template);
    const INLINE = /\{\{#if scoped_test_command\}\}[^\n]*?\{\{\/if\}\}/g;
    expect(source.match(INLINE) ?? []).toHaveLength(1);
    expect(source.replace(INLINE, '')).not.toMatch(/scoped_test_command|scoped run/);
    const unset = renderTemplate(template, context(false));
    expect(unset).toBe(Handlebars.compile(source.replace(INLINE, ''), { noEscape: true })(context(false)));
    const line = renderTemplate(template, context(true)).split('\n').find((l) => l.includes('Run the full suite after each fix'));
    expect(line).toContain('Run the full suite after each fix and roll back failing fixes. In a review fix round, the scoped run per `project-test-runner` stands in for the full suite.');
  });

  it('verify keeps the full run: a scoped record never satisfies 5/5', () => {
    const body = section(renderTemplate('skills/prospec-verify.hbs', context(true)), '### Step 0: Record the test run');
    expect(body).toMatch(/A scoped record .* never satisfies 5\/5 — record a full run/);
    expect(body).not.toMatch(/--record-tests --scoped --change/);
  });
});

// REQ-TEMPLATES-284: verify names the full-run reuse opt-in only where the project
// enabled it; unset, verify renders exactly as without the condition.
describe('full-run reuse guidance rendering (REQ-TEMPLATES-284)', () => {
  const INLINE = /\{\{#if full_run_reuse\}\}[^{]*\{\{\/if\}\}/g;
  const verify = (reuse: boolean) =>
    renderTemplate('skills/prospec-verify.hbs', { ...planningVerifierContext(), full_run_reuse: reuse });

  it('has one inline condition, and unset renders as the template without it', () => {
    const source = readTemplateSource('skills/prospec-verify.hbs');
    expect(source.match(INLINE) ?? []).toHaveLength(1);
    expect(source.replace(INLINE, '')).not.toMatch(/full_run_reuse|reuse_full_run/);
    const baseline = Handlebars.compile(source.replace(INLINE, ''), { noEscape: true })({ ...planningVerifierContext(), full_run_reuse: false });
    expect(verify(false)).toBe(baseline);
  });

  it('when enabled, Step 0 sends the opt-in to the certified-reuse assessment path and keeps a real run otherwise', () => {
    const combined = renderTemplate('skills/prospec-verify.hbs', { ...context(true), full_run_reuse: true });
    for (const content of [verify(true), combined]) {
      const body = section(content, '### Step 0: Record the test run');
      const lines = body.split('\n');
      const defaultLine = lines.find((line) => line.startsWith('1. **Default**'));
      expect(defaultLine).toBe('1. **Default** — Unless `test_evidence.exclude_knowledge: true`, `test_evidence.reuse_full_run: true` or `test_evidence.scope: change`, execute below.');
      expect(lines.find((line) => line.startsWith('2. **Opt-in assessment**'))).toMatch(/omit execution only when the target is enumerated in `subjects` and has certified `test_evidence\[<name>\]` for the compatible full-suite run\. Otherwise execute below/);
    }
    expect(section(combined, '### Step 0: Record the test run')).toMatch(/A scoped record .* never satisfies 5\/5 — record a full run/);
  });
});
