import { readFileSync } from 'node:fs';
import { marked, type Tokens } from 'marked';
import { assert, describe, expect, it } from 'vitest';
import { USER_END, USER_START } from '../../src/lib/content-markers.js';
import { extractUserSections } from '../../src/lib/content-merger.js';
import { findTable } from '../../src/lib/markdown-table.js';

const read = (file: string) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const guide = read('tests/workflow-verification.md');
const target = 'tests/workflow-verification.md#when-to-extend-coverage';

function sectionOf(text: string, heading: string) {
  const tokens = marked.lexer(text).filter(t => t.type !== 'space');
  const start = tokens.findIndex(t => t.type === 'heading' && t.raw.trimEnd() === heading);
  expect(start, heading).toBeGreaterThan(-1);
  const end = tokens.findIndex((t, i) => i > start && t.type === 'heading' && t.depth <= 2);
  const blocks = tokens.slice(start + 1, end < 0 ? undefined : end);
  expect(blocks.length).toBeGreaterThan(0);
  return { before: tokens.slice(0, start), blocks };
}

const heading = '## When to extend coverage';

function checkGuide(text: string) {
  const { before, blocks } = sectionOf(text, heading);
  // Keep the table first so another heading cannot claim its anchor.
  expect(before.filter(t => t.type !== 'paragraph').map(t => t.raw.trimEnd())).toEqual(['# Which workflow checks to run']);
  expect(blocks.map(t => t.type)).toEqual(['paragraph', 'table', 'paragraph', 'list']);
  expect(blocks.map(t => t.raw.trimEnd()).join('\n\n')).toBe([
    '**Plan** each method independently, even when both apply. Add tasks for missing coverage and keep applicable Vitest regressions.',
    '',
    '| Method | Trigger | Decision |',
    '|---|---|---|',
    '| Lean | Grade inputs, thresholds, precedence, caps or advancement eligibility | Compare the Lean inputs with the TypeScript call. If they cannot represent the change or distinguish old and new results, extend the model, hand-scored boundaries and replay. Update proofs when a universal guarantee changes. |',
    '| TLA+ | Admission, routing, retries, evidence invalidation, archive or cross-item ordering | Check whether TLC can reach the new behavior and reject a wrong move. For a missing state, transition or property, add the smallest bounded model or extension with a reachability probe and a fault counterexample. |',
    '| Neither | Fully covered behavior, copy edits or behavior-preserving refactors | Cite the existing case or give the reason each method is inapplicable. |',
    '',
    '**Review** the actual diff against the plan. Label each check added, reused, inapplicable or unexecuted and explain why.',
    'A rerun alone counts as reuse. Map model actions to implementation tests.',
    '**Verify** with commands, versions, normal results, counterexamples and corresponding Vitest cases.',
    'If a tool is unavailable, mark the check unexecuted, explain how to reproduce it and never report a pass.',
    '',
    '- **#529** — extend Lean. The old replay omitted `lateCaptureAdvisory`. The [paired replay](lean-grade/README.md#paired-replay) now distinguishes a missing cap. No routing change is needed to expose this grade difference.',
    '- **#531** — extend TLA+. The previous model tracked a single change and could not express a conflict between two changes. [Batch publication](workflow-model/README.md#batch-publication) checks this interaction. Grading stays unchanged.',
    '- **Copy only** — extend neither method when inputs, decisions and transitions are unchanged. Keep relevant document contracts.',
  ].join('\n'));
}

describe('repository workflow verification guidance', () => {
  it.each(['AGENTS.md', 'CLAUDE.md'])('links from the preserved block of %s', file => {
    const doc = read(file);
    const link = `[coverage decision table](${target})`;
    const instruction = `When planning, reviewing or verifying workflow changes, use the ${link} to decide whether to extend Lean or TLA+ checks.`;
    expect(extractUserSections(doc).some(block => block.endsWith(USER_END) && block.includes(instruction))).toBe(true);

    const tokens = marked.lexer(doc);
    const start = tokens.findIndex(t => t.type === 'html' && t.raw.trim() === USER_START);
    const end = tokens.findIndex((t, i) => i > start && t.type === 'html' && t.raw.trim() === USER_END);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const paragraph = tokens.slice(start + 1, end).find(
      (t): t is Tokens.Paragraph => t.type === 'paragraph' && t.text === instruction,
    );
    expect(paragraph?.tokens).toContainEqual(expect.objectContaining({ type: 'link', raw: link, href: target }));
  });

  it('links from the tests module', () => {
    const href = '../../../../' + target;
    const link = `[Extend coverage](${href})`;
    const { blocks } = sectionOf(read('prospec/ai-knowledge/modules/tests/README.md'), '## Key Files');
    const table = blocks.find((t): t is Tokens.Table => t.type === 'table');
    assert.isDefined(table);
    const lines = table.raw.trimEnd().split('\n');
    expect(lines.every(line => line.startsWith('|'))).toBe(true);
    const source = findTable(lines, { isTarget: h => h.join('/') === 'file/purpose' });
    assert.isNotNull(source);
    expect(table.rows).toHaveLength(source.rows.length);
    const row = table.rows.find(([file]) => file?.text === '`tests/e2e/cli-*.test.ts`');
    const purpose = row?.[1];
    expect(purpose?.text.startsWith('`helpers/run-cli.ts` (MCP cwd/stdout). ' + link + ',')).toBe(true);
    expect(purpose?.tokens).toContainEqual(expect.objectContaining({ type: 'link', raw: link, href }));
  });

  it('distinguishes extending, reusing and skipping checks', () => {
    checkGuide(guide);
    const preface = 'cannot represent reachability independently rerun alone unexecuted #529 #531 Copy only';
    checkGuide([preface, ...guide.split('\n')].join('\r\n'));
    for (const earlier of ['## When to extend coverage?', '## WHEN TO EXTEND COVERAGE', '### When to extend coverage']) {
      expect(() => checkGuide(guide.replace(heading, earlier + '\n\n' + heading)), earlier).toThrow();
    }
  });
});
