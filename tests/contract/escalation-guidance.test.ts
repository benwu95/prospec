import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderTemplate } from '../../src/lib/template.js';
import { escalationFailureDetails, reduceEscalationHistory } from '../../src/lib/escalation.js';
import { ESCALATION_RULE_LINES, formatEscalationDecision } from '../../src/cli/formatters/error-output.js';
import { ABANDON_RESTORE_LINE, formatChangeAbandonOutput } from '../../src/cli/formatters/change-abandon-output.js';
import { ABANDON_ORDER_HELP } from '../../src/cli/commands/change-abandon.js';
import { BREAK_GLASS_PREFIX } from '../../src/types/status.js';
import type { ChangeAbandonResult } from '../../src/types/abandon.js';

const root = path.resolve('src/templates/skills');
const consumers = ['archive', 'ff', 'plan', 'review', 'tasks', 'verify'].map(name => `prospec-${name}.hbs`)
  .concat(['references/cascade-protocol.hbs', 'references/circuit-breaker.hbs']);
const render = (name: string) => renderTemplate(`skills/${name}`, { break_glass_prefix: BREAK_GLASS_PREFIX });

// What stays in the skill's abandon section: relay the CLI output, and the standing rule.
const obligations = [
  'Relay its output and use the paths it reports',
  "Never restore abandoned work without the human's authorization",
];
function assertRestoration(content: string): void {
  const section = /^### Abandon an attempt\n([\s\S]*?)(?=^#{1,3} |$(?![\s\S]))/m.exec(content)?.[1];
  expect(section?.trim()).toBeTruthy();
  for (const obligation of obligations) expect(section).toContain(obligation);
  expect(section).toMatch(/prospec change abandon <name> --reason <text>/);
  expect(section).not.toMatch(/git (reset|clean|checkout)|reverse.*unstaged|Codex|Claude|GPT|Gemini/i);
}
function guidance(content: string): string {
  const match = /^## Escalation Decision \(CLI-Owned\)\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(content);
  expect(match?.[1]?.trim()).toBeTruthy();
  return match![1]!;
}
/** The skill's own share: one pointer to the CLI block, plus the rules that hold at all times. */
function assertContract(section: string): void {
  expect(section).toMatch(/On `ESCALATE_TO_HUMAN`, present the CLI block[^\n]*and stop\./);
  expect(section).toMatch(/^- Only the human's `Manual override: <reason>` grants an attempt; never self-authorize\.$/m);
  expect(section).toMatch(/^- PASS retains override history, prose and fences\.$/m);
  expect(section).toMatch(/prospec change abandon.*--reason/);
  expect(section).not.toMatch(/automatically roll back|Progression may then proceed/);
}

// What moved to the CLI: the output a station presents now states these itself.
const decision = () => {
  const history = reduceEscalationHistory(['e1', 'e2'].map(event_id => ({ skill: 'prospec-escalation', result: 'WARN', escalation: { kind: 'trigger' as const, station: 'prospec-review' as const, event_id, trigger: 'oscillation' as const } })), 3);
  return escalationFailureDetails(history, 'prospec-review', 'persistent_test_failure', { artifact_persisted: true }).decision!;
};
function assertEscalationBlock(block: string): void {
  expect(block).toMatch(/Present this block to the developer and stop\./);
  expect(block).toMatch(/observed escalation and a report warning[^\n]*grant no attempt/);
  expect(block).toMatch(/Replaying a recorded event consumes no grant/);
  expect(block).toMatch(/resolving the event expires its unused grants/);
  // Carried by the exits the CLI already printed: one grant is one attempt, tests stay their
  // own gate, and re-scope neither regresses status nor unlocks the event.
  expect(block).toMatch(/break-glass[^\n]*explicit nonempty human reason can authorize one new attempt/);
  expect(block).toMatch(/break-glass[^\n]*[Tt]ests remain an independent gate/);
  expect(block).toMatch(/re-scope[^\n]*lifecycle gates; they neither regress status nor unlock this event/);
}
const abandonResult = {
  changeName: 'old', reason: 'Disproved', archiveDir: '/main/.prospec/abandoned/2026-12-21-old',
  preservationDir: '/main/.prospec/abandoned/2026-12-21-old/preservation', preservedFileCount: 3,
  projectRoot: '/main', gitPrefix: '', issue: '#536',
} as unknown as ChangeAbandonResult;
function abandonOutput(): string {
  let out = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => { out += String(chunk); return true; });
  formatChangeAbandonOutput(abandonResult);
  vi.restoreAllMocks();
  return out;
}
const abandonDisclosures = [
  'Preserved files: 3 (captured manifest entries; excludes gitlink pins)',
  'Work tree was not restored; the preserved count is not its current dirty-file count.',
  'Inspect the preservation data and decide whether to restore the work using version control.',
  ABANDON_RESTORE_LINE,
];
function assertAbandonOutput(output: string): void {
  const lines = output.split('\n');
  for (const disclosure of abandonDisclosures) expect(lines).toContain(disclosure);
  expect(lines).toContain(`Abandoned artifacts: ${abandonResult.archiveDir}`);
}

afterEach(() => { vi.restoreAllMocks(); });

describe('CLI-owned escalation guidance', () => {
  it('renders the same bounded guidance at every recursively discovered consumer', () => {
    const actual = fs.readdirSync(root, { recursive: true }).map(String)
      .filter(name => name.endsWith('.hbs') && fs.readFileSync(path.join(root, name), 'utf8').includes('{{> escalation-guidance}}')).sort();
    expect(actual).toEqual([...consumers].sort());
    const rendered = consumers.map(name => guidance(render(name)));
    for (const section of rendered) { assertContract(section); assertRestoration(section); }
    expect(new Set(rendered.map(text => text.trim())).size).toBe(1);
  });
  it.each(obligations)('rejects deletion or relocation of the obligation: %s on all consumers', (obligation) => {
    for (const consumer of consumers) {
      const content = render(consumer);
      assertRestoration(content);
      expect(content).toContain(obligation);
      const changed = content.replaceAll(obligation, '');
      expect(changed).not.toBe(content);
      expect(() => assertRestoration(changed)).toThrow();
      expect(() => assertRestoration(changed + `\n### Adjacent section\n${obligation}\n`)).toThrow();
    }
  });
  it('kills deletion of every enforcement predicate instead of merely matching a heading', () => {
    const section = guidance(render('prospec-review.hbs'));
    const predicates = section.split('\n').filter(line => /^- |^On `ESCALATE_TO_HUMAN`|^When the human abandons/.test(line));
    expect(predicates).toHaveLength(4);
    for (const line of predicates) {
      expect(() => assertContract(section.replace(line, ''))).toThrow();
    }
  });
  it('keeps the skill share to a pointer: the operating rules are not restated in it', () => {
    const section = guidance(render('prospec-plan.hbs'));
    expect(section).not.toMatch(/[Rr]eplay|expires|preservedFileCount|gitlink|stage metadata|--overturned/);
    expect(section.split('\n').filter(line => line.trim() !== '')).toHaveLength(5);
  });
});

describe('rules the CLI output now carries (REQ-CLI-070, REQ-CLI-061, REQ-TESTS-132)', () => {
  it('the escalation block states every rule that left the skill', () => {
    const block = formatEscalationDecision(decision()).join('\n');
    assertEscalationBlock(block);
    for (const line of ESCALATION_RULE_LINES) {
      expect(() => assertEscalationBlock(block.replace(line, ''))).toThrow();
    }
    for (const exit of ['break-glass', 're-scope']) {
      const without = block.split('\n').filter(line => !line.startsWith(`  • ${exit}`)).join('\n');
      expect(without).not.toBe(block);
      expect(() => assertEscalationBlock(without)).toThrow();
    }
  });
  it('the abandon output states each disclosure that left the skill', () => {
    const output = abandonOutput();
    assertAbandonOutput(output);
    for (const disclosure of abandonDisclosures) {
      const removed = output.replace(`${disclosure}\n`, '');
      expect(removed).not.toBe(output);
      expect(() => assertAbandonOutput(removed)).toThrow();
    }
  });
  it('the abandon help states the working order that left the skill', () => {
    expect(ABANDON_ORDER_HELP).toMatch(/save work, stage metadata, verify and publish, clean the source/);
    const source = fs.readFileSync(path.resolve('src/cli/commands/change-abandon.ts'), 'utf8');
    expect(source).toMatch(/\.addHelpText\('after', `\\n\$\{ABANDON_ORDER_HELP\}`\)/);
    expect(source).toMatch(/--overturned <field>', 'Existing scalar Premise leaf disproved by evidence/);
  });
});
