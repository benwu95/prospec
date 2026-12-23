import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCorpus } from '../../scripts/evaluate-workflow.js';
import { mandatoryLedger } from '../../scripts/workflow-eval/context.js';
import { SCENARIO_IDS } from '../../scripts/workflow-eval/protocol.js';
import { mandatoryCitations, startupLoadingSection } from '../helpers/mandatory-loads.js';
import {
  generateMandatoryPolicies,
  type MandatoryPolicyFixture,
} from '../../scripts/workflow-eval/generate-mandatory-policies.js';
import STATION_BASELINE from '../fixtures/station-reference-baseline.json' with { type: 'json' };

/**
 * Scenario-level mandatory context: what the SHIPPED instructions require a station
 * to load before any phase work, per route. The inventory is version-controlled and
 * audited; the ceiling is the pre-change cost. Both together make REQ-TEMPLATES-081
 * checkable — an instruction edit that quietly adds a mandatory load turns this red,
 * and a "slimmer" skill that displaced prose into a mandatory reference gains nothing
 * because the reference is inside the closure.
 */
const fixture = JSON.parse(
  readFileSync(resolve('tests/fixtures/workflow-eval/mandatory-policies.json'), 'utf8'),
) as { version: 1; ceilings: Record<string, number>; policies: Record<string, Parameters<typeof mandatoryLedger>[1]> };

// The deployed host copy agent sync keeps current — the bytes an agent actually loads.
function shippedInstructions(): Record<string, string> {
  const root = resolve('.agents/skills');
  const files: Record<string, string> = {};
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const absolute = join(entry.parentPath, entry.name);
    files[`.agents/skills/${absolute.slice(root.length + 1).replaceAll('\\', '/')}`] = readFileSync(absolute, 'utf8');
  }
  return files;
}

/**
 * The MANDATORY set a deployed skill actually declares, read from its own Startup
 * Loading block through the SHARED parser the per-skill ledger uses. The fixture
 * inventory is compared against this, so an instruction edit that quietly adds a
 * mandatory load cannot hide by being absent from a hand-written list.
 */
function declaredMandatory(skillPath: string, instructions: Record<string, string>): string[] {
  const raw = instructions[skillPath];
  expect(raw, `${skillPath} must be deployed`).toBeDefined();
  const section = startupLoadingSection(raw!, (message) => { expect.fail(`${skillPath}: ${message}`); });
  return [...mandatoryCitations(section, skillPath.slice(0, skillPath.lastIndexOf('/')))].sort();
}

/**
 * Shrink-only anchors, deliberately OUTSIDE the fixture they bound: the fixture's own
 * rows are what a ceiling is compared against, so a ceiling checked only against the
 * fixture can never fail (round-2 T2-2). Unlike the per-skill ledger, this closure
 * measures what a RUN must load, project conventions included — hence `quick`, the one
 * scenario routed through implement, carries its mandatory `_conventions.md`.
 *
 * `proven-backfill` 23_318 → 23_372 and `stale-delta` 12_818 → 12_872 (both route through
 * review): the review skill's Loop step 3 and NEVER list
 * gained the CLI test-refusal / `ESCALATE_TO_HUMAN` handling and `review-format` its
 * test-failure metrics paragraph (fresh-test gates) — the duplicated test-policy prose
 * they replace was shorter than the new behavior they must name; `quick` absorbed the
 * implement skill's one-sentence change without moving.
 *
 * Every scenario raised by the opt-in plan sign-off pause (add-plan-signoff-pause):
 * `quick` 16_382 → 16_505, `standard-ui` 15_282 → 15_380, `proven-backfill` 23_372 → 23_556,
 * `equivalent-commit` / `multi-change` 12_676 → 12_794, `reverify-c` 15_463 → 15_678,
 * `missing-receipt` 5_627 → 5_891, `stale-delta` 12_872 → 12_939 — ff's plan phase gained
 * the sign-off selection row and gate, the cascade Step 5 its sign-off HALT, archive the
 * Plan Decision carry-over, metadata-format the `signoff_option` stamp, and ff / cascade-protocol
 * the NEVER rule on the `PROSPEC_PAUSE_AT` override.
 *
 * `quick` 16_505 → 16_516 when the 2026-09-25 learn Sweep synced PB-001's set-or-structure
 * clause into the `prospec-implement` NEVER list (quick routes through implement).
 */
// Class sweep: review Loop step 3/4 and Persistence add +263 body tokens;
// mandatory review-format adds +26. Measured closures +289: proven-backfill
// 23_405 → 23_694 and stale-delta 12_867 → 13_156. Ceilings raised, not earned:
// 23_556 → 23_694 and 12_939 → 13_156; other routes retain their bounds.
// External research: the plan skill renders the shared research rules, its Phase 4 trigger
// and the Phase 6 FLAWS triage (+898 body tokens). Measured missing-receipt closure
// 5_887 → 6_786; ceiling raised, not earned: 5_891 → 6_786; other routes retain their bounds.
// PR #422 follow-up: the triage line that a FLAWS-graded finding stays open adds +21
// (6_786 → 6_807), at the developer's request; other routes retain their bounds.
// Station rules for graduated references, CLI free text and gate output (add-req-language-gate-rules): the
// language-policy partial reaches ff and tasks, review and verify gain the gate-output rule and warning
// placeholders; plan and tasks delete three NEVER items that restated body rules (missing-receipt stays
// within its bound). Measured quick 16_510 → 16_575, proven-backfill 23_610 → 23_826, stale-delta
// 13_101 → 13_232; ceilings raised, not earned: 16_516 → 16_575, 23_694 → 23_826, 13_156 → 13_232.
const CEILING_ANCHORS: Record<string, number> = {
  // standard-ui 15_380 → 16_426 (replace-design-station): the retired design route became tasks → implement,
  // the quick route; set by the route change, not by instruction growth.
  // continue-context-by-request-scope: the Next-Step Handoff's request-scope clause (+24 chars, +6 tokens in each
  // including skill; non-advance and terminal text frozen). Measured standard-ui 16_411 → 16_429; ceiling raised,
  // not earned: 16_426 → 16_429. Other routes stay within their bounds.
  // lower-skill-context-cost (#536): the escalation guidance and CLI probe partials shrank, the seven
  // Exit Gate copies became one partial and verify lost its duplicated narrative and quick-only blocks.
  // Every route LOWERED to its measurement, earned: quick 16_575 → 15_894, standard-ui 16_429 →
  // 15_894, proven-backfill 23_826 → 22_344, equivalent-commit and multi-change 12_794 → 12_441,
  // reverify-c 15_678 → 14_417, missing-receipt 6_807 → 6_346, stale-delta 13_232 → 12_742.
  quick: 15_894, 'standard-ui': 15_894, 'proven-backfill': 22_344, 'equivalent-commit': 12_441,
  'reverify-c': 14_417, 'missing-receipt': 6_346, 'stale-delta': 12_742, 'multi-change': 12_441,
};

describe('scenario mandatory context closure (REQ-TEMPLATES-081, REQ-TESTS-116)', () => {
  it('matches every declared MANDATORY load in the deployed skills it routes through', () => {
    const instructions = shippedInstructions();
    for (const [id, policy] of Object.entries(fixture.policies)) {
      for (const root of policy.roots) {
        for (const skill of root.paths) {
          // Set equality, both directions: a load added to the instructions and a
          // stale edge left in the fixture are each a failure here.
          expect([...(policy.dependencies[skill] ?? [])].sort(), `${id}: ${skill}`)
            .toEqual(declaredMandatory(skill, instructions));
        }
      }
    }
  });

  it('covers every scenario with an audited inventory and its recorded ceiling', () => {
    expect(Object.keys(fixture.policies).sort()).toEqual([...SCENARIO_IDS].sort());
    expect(Object.keys(fixture.ceilings).sort()).toEqual([...SCENARIO_IDS].sort());
    for (const [id, policy] of Object.entries(fixture.policies)) {
      expect(fixture.ceilings[id], `${id} ceiling may only shrink`).toBeLessThanOrEqual(CEILING_ANCHORS[id]!);
      expect(policy.audit, id).toMatch(/Startup Loading/);
      expect(policy.roots.length, id).toBeGreaterThan(0);
      // Every leaf declares an explicit (possibly empty) edge list — the ledger
      // refuses an unknown source rather than silently skipping it.
      for (const root of policy.roots) for (const path of root.paths) expect(Object.hasOwn(policy.dependencies, path), `${id}: ${path}`).toBe(true);
    }
  });

  it('resolves each inventory against the shipped instructions and stays at or under its ceiling', async () => {
    const corpus = await loadCorpus(resolve('tests/fixtures/workflow-eval'));
    const instructions = shippedInstructions();
    // A mandatory PROJECT file (the conventions the implement station must load) is
    // not part of the shipped skills and not in the disposable scenario fixture; its
    // real cost is this repository's own copy, so that is what the ledger measures.
    const projectFiles: Record<string, string> = {};
    for (const policy of Object.values(fixture.policies)) {
      for (const sources of Object.values(policy.dependencies)) {
        for (const path of sources) {
          if (path.startsWith('.agents/skills/') || Object.hasOwn(projectFiles, path)) continue;
          projectFiles[path] = readFileSync(resolve(path), 'utf8');
        }
      }
    }
    for (const scenario of corpus.scenarios) {
      const ledger = mandatoryLedger({ ...scenario.files, ...instructions, ...projectFiles }, fixture.policies[scenario.id]!);
      // Unprovable is not "small": a missing mandatory source fails, never passes as zero.
      expect(ledger.errors, scenario.id).toEqual([]);
      expect(ledger.available, scenario.id).toBe(true);
      expect.soft(ledger.estimated_tokens, `${scenario.id} mandatory context`).toBeLessThanOrEqual(fixture.ceilings[scenario.id]!);
      expect(ledger.loads.length, scenario.id).toBeGreaterThan(0);
    }
  });
});

/**
 * The third leg. Two already meet here: the fixture inventory and the deployed
 * instructions read through the shared parser. This adds the registry the
 * instructions are now generated from, plus the PRE-MIGRATION copy of the whole
 * policy file — so "the single source agrees" is proved against a value captured
 * before the single source existed, not against the fixture it now writes.
 */
describe('mandatory inventory agrees with the registry and the pre-migration record', () => {
  const frozen = (STATION_BASELINE as unknown as {
    mandatory_policies: { ceilings: Record<string, number>; policies: MandatoryPolicyFixture['policies'] };
  }).mandatory_policies;

  it('regenerates every scenario from STATION_REFERENCES with no value diff', () => {
    const generated = generateMandatoryPolicies(fixture as MandatoryPolicyFixture, 'prospec/ai-knowledge');
    expect(generated.policies).toEqual(fixture.policies);
    expect(generated.ceilings).toEqual(fixture.ceilings);
  });

  it('keeps every ceiling, route, audit note and edge at its pre-migration value', () => {
    expect(fixture.ceilings).toEqual(frozen.ceilings);
    expect(fixture.policies).toEqual(frozen.policies);
    // The anchors bound the fixture from outside it, and this change moved none.
    expect(CEILING_ANCHORS).toEqual(frozen.ceilings);
  });
});
