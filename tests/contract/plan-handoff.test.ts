import { expect, it } from 'vitest';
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
    rules: [/--skill prospec-plan --verifier-report <file>/, ...completion, /Then run `prospec status`/],
  },
  {
    template: 'prospec-ff', heading: ff, row: '> - [ ] (standard/full) Architecture Verifier',
    rules: [/PASS\/WARN/, /Phase 6 complete with no outstanding mandatory corrections/],
  },
  {
    template: 'references/cascade-protocol', heading: '## Per-Station Execution Loop', row: '4. **Step 4',
    rules: [/For plan, complete Phase 6 before Step 5/],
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
    template: 'references/candidate-evaluation', heading: selection, row: '- **The human picks another option**',
    rules: [/revise `plan.md`, `delta-spec.md`, and `decision.json`/, /new full audit/, /complete Phase 6/, /then the human signs off/],
  },
  {
    template: 'references/human-decision', heading: '## Responses', row: '| Adjusts named details |',
    rules: [/Update the plan/, /behavior change requires a new full audit/, ...completion, /Then sign off the updated version/],
  },
  {
    template: 'references/scope-change', heading: '## REQ Layer', row: 'A requirement',
    rules: [/independent verifier/, /new full audit/, /without changing status/, ...completion,
      /When the plan carried a human sign-off/, /the developer signs off the updated version/],
  },
  {
    template: 'references/metadata-format', heading: '## `quality_log` entry shape', row: '- **`verifier_kind`**',
    rules: [/plan only/, /`full` or `confirmation`/, /counts as `full` for statistics only/, /cannot anchor a confirmation/],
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
