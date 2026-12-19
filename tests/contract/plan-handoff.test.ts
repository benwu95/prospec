import { expect, it } from 'vitest';
import { findTable, splitTableRow } from '../../src/lib/markdown-table.js';
import { renderTemplate } from '../../src/lib/template.js';
import { planningVerifierContext } from '../../src/services/agent-sync.service.js';

const completion = [
  /[Cc]omplete Phase 6/,
  /Advice alone needs no further check/,
  /A PASS or WARN with mandatory corrections requires a recorded successful confirmation/,
];
const ff = '### Phase 3: Plan Generation';
const selection = '## Selection Paths';
const paths = [
  {
    template: 'prospec-ff', heading: ff, row: '| Verdict |',
    rules: [/--skill prospec-plan --verifier-report <file>/, ...completion, /AWAITING_HUMAN_VERIFIER_DECISION/, /Then run `prospec status`/],
  },
  {
    template: 'prospec-ff', heading: ff, row: '> - [ ] (standard/full) Architecture Verifier',
    rules: [/PASS\/WARN/, /Phase 6 complete with no outstanding mandatory corrections/],
  },
  {
    template: 'references/cascade-protocol', heading: '## Per-Station Execution Loop', row: '4. **Step 4',
    rules: [/For plan and tasks, complete Phase 6 before Step 5/],
  },
  {
    template: 'references/cascade-protocol', heading: '## Station Transition Gates', row: '| **plan** | `tasks` |',
    rules: [/Architecture Verifier PASS or WARN on five orthogonal dimensions/, ...completion,
      /Break-Glass grant alone never satisfies the verifier gate/],
  },
  {
    template: 'references/candidate-evaluation', heading: selection, row: 'Complete Phase 6',
    rules: [...completion, /Then run `prospec status`/],
  },
  {
    template: 'references/candidate-evaluation', heading: selection, row: '- **Selection**',
    rules: [/Keep the recommendation/, /actual choice/, /new full audit/, /without another sign-off/],
  },
  {
    template: 'references/human-decision', heading: '## Responses', row: '| Adjusts named details |',
    rules: [/Update the plan/, /behavior change requires a new full audit/, ...completion, /Continue on success without a second sign-off/],
  },
  {
    template: 'references/scope-change', heading: '## REQ Layer', row: 'A requirement',
    rules: [/independent verifier/, /new full audit/, /without changing status/, ...completion, /change log --json.*halted/,
      /When the plan carried a human sign-off/, /the developer signs off the updated version/],
  },
  {
    template: 'references/cascade-protocol', heading: '## Per-Station Execution Loop', row: '5. **Step 5',
    rules: [/AWAITING_HUMAN_VERIFIER_DECISION`.*HALT/, /outstanding corrections/, /no `EscalationReport`\. Resume Step 1 after explicit reply/],
  },
  {
    template: 'references/cascade-protocol', heading: '## Station Transition Gates', row: '| **tasks** | `implement` |',
    rules: [/--skill prospec-tasks --verifier-report <file>/, ...completion],
  },
  {
    template: 'prospec-ff', heading: '### Phase 4: Tasks Generation', row: '| Verdict |',
    rules: [/--skill prospec-tasks --verifier-report <file>/, ...completion, /AWAITING_HUMAN_VERIFIER_DECISION/, /prospec status/],
  },
  {
    template: 'references/metadata-format', heading: '## `quality_log` entry shape', row: '- **`verifier_kind`**',
    rules: [/plan and tasks/, /`full` or `confirmation`/, /counts as `full` for statistics only/, /cannot anchor a confirmation/],
  },
];

it.each(paths)('$template $heading — $row enforces the plan handoff in order', ({ template, heading, row, rules }) => {
  const lines = renderTemplate(`skills/${template}.hbs`, planningVerifierContext()).split('\n');
  const start = lines.findIndex(line => line.startsWith(heading));
  expect(start).toBeGreaterThanOrEqual(0);
  const end = lines.findIndex((line, i) => i > start && /^#{1,3} /.test(line));
  const rows = lines.slice(start + 1, end < 0 ? undefined : end).filter(line => line.startsWith(row));
  expect(rows).toHaveLength(1);
  const original = rows[0]!;
  const assertHandoff = (text: string) => {
    let previous = -1;
    for (const rule of rules) {
      const index = text.search(rule);
      expect(index, rule.source).toBeGreaterThan(previous);
      previous = index;
    }
    expect(text).not.toMatch(/After the plan verifier is recorded|continue on any WARN/i);
  };
  assertHandoff(original);
  for (const rule of rules) {
    const weakened = original.replace(rule, '');
    expect(weakened).not.toBe(original);
    expect(() => assertHandoff(weakened)).toThrow();
  }
});

it('shows every option against the same concrete criteria, separately from metrics', () => {
  const text = renderTemplate('skills/references/human-decision.hbs', planningVerifierContext());
  const table = text.split('## Plan Direction by Scale')[1]?.split('## Responses')[0] ?? '';
  const fixed = [
    'Design', 'Interface', 'Data and state', 'Advantages', 'Drawbacks and risks', 'Best fit',
    'Estimated cost', 'Switch now', 'Switch after implementation',
  ];
  const guidance = [
    /decision-specific rows.*same concrete.*different.*no quota/i,
    /after the table.*plain language.*decisive difference.*gains and losses.*recommend.*change your choice/i,
    /hide.*option names.*fixed rows.*still explain/i,
  ];
  const check = (value: string) => {
    const lines = value.split('\n');
    const block = findTable(lines, { isTarget: headers => headers[0] === 'criterion' });
    expect(block?.headers).toEqual(['Criterion', 'A · File', 'B · Database']);
    expect(splitTableRow(lines[block!.start + 1]!)).toEqual(['---', '---', '---']);
    const before = lines.slice(0, block!.start).join('\n');
    for (const rule of guidance) expect(before).toMatch(rule);
    expect(block!.rows.slice(0, fixed.length).map(row => row[0])).toEqual(fixed);
    const scenarios = block!.rows.slice(fixed.length);
    expect(scenarios.length).toBeGreaterThan(0);
    for (const [question] of scenarios) expect(question).toMatch(/\?$/);
    for (const row of block!.rows) {
      expect(row).toHaveLength(3);
      expect(row.every(cell => cell.length > 0)).toBe(true);
      expect(row[1]).not.toBe(row[2]);
    }
    const summary = lines.slice(block!.end).join('\n').trimStart().split('\n')[0];
    expect(summary).toMatch(/single writer.*snapshot.*history.*switch.*audit/i);
  };
  check(table);
  for (const mutant of [
    '', 'A is simpler.', '| option | estimated_lines |\n| A | 10 |',
    table.replace(/[^|]+\|$/gm, ''), table.replace(/^\| [^|]+\? \|.*\n/gm, ''),
    ...fixed.map(label => table.split('\n').filter(line => !line.startsWith(`| ${label} |`)).join('\n')),
    ...guidance.map(rule => table.replace(rule, '')),
    table.replace(/^.*single writer.*snapshot.*$/im, ''),
    table.replace('|---|---|---|', 'separator'), table.replace('| Design', '\n| Design'),
  ]) {
    expect(mutant).not.toBe(table);
    expect(() => check(mutant)).toThrow();
  }
});

it.each([
  ['prospec-plan', '### Phase 4:', '### Phase 6:'],
  ['prospec-ff', ff, '| Verify |'],
  ['references/cascade-protocol', '3. **Step 3', '4. **Step 4'],
])('%s resolves the direction before verification', (template, start, end) => {
  const source = renderTemplate(`skills/${template}.hbs`, planningVerifierContext());
  const check = (value: string) => {
    const position = value.indexOf(start);
    expect(position).toBeGreaterThan(-1);
    const boundary = value.indexOf(end, position);
    expect(boundary).toBeGreaterThan(position);
    const part = value.slice(position, boundary);
    expect(part).toMatch(/on `AWAITING_HUMAN_PLAN_SIGNOFF`,? show the comparison table and decision summary for two or more concrete approaches, or the single-direction summary, and stop for explicit authorization/i);
    expect(part).toMatch(/without a pause or new decision.*(?:autonomous|never ask)/i);
    expect(part).not.toMatch(/after completing Phase 6|STOP after plan/);
  };
  check(source);
  for (const mutant of [
    source.replace(/stop for explicit authorization/gi, ''),
    source.replace(/two or more concrete approaches/gi, ''),
    source.replace(/decision summary/gi, ''),
    source.replace(/without a pause or new decision/gi, ''),
    source.replace('show the comparison table', 'only for full, show the comparison table'),
    source.replace('concrete approaches, or', 'concrete approaches under full, or'),
  ]) {
    expect(mutant).not.toBe(source);
    expect(() => check(mutant)).toThrow();
  }
});
