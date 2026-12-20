import { describe, it, expect } from 'vitest';
import {
  formatWorkflowReason,
  HUMAN_HALT_CODES,
  isHumanHaltCode,
  normalizeStationName,
  SDD_STATIONS,
  STATION_SKILLS,
  type ChangeRoute,
  type StationReferenceMapRow,
} from '../../../src/types/status.js';
import { SKILL_DEFINITIONS } from '../../../src/types/skill.js';

/**
 * The station vocabulary is the routing contract (REQ-TYPES-070): the router
 * names a station, the formatter turns it into a skill to invoke. A station with
 * no skill would print `undefined` at the one place the user is told what to run.
 */
describe('SDD_STATIONS (REQ-TYPES-070)', () => {
  it('is the canonical order, with non-status stations in place', () => {
    expect(SDD_STATIONS).toEqual([
      'story',
      'plan',
      'tasks',
      'promote',
      'implement',
      'knowledge-update',
      'review',
      'verify',
      'archive',
    ]);
  });

  it('places promote immediately before implement — the status its promotion lands at', () => {
    expect(SDD_STATIONS.indexOf('promote')).toBe(SDD_STATIONS.indexOf('implement') - 1);
  });

  it('places knowledge-update immediately between implement and review — Knowledge syncs before the evidence is recorded', () => {
    expect(SDD_STATIONS.indexOf('knowledge-update')).toBe(SDD_STATIONS.indexOf('implement') + 1);
    expect(SDD_STATIONS.indexOf('review')).toBe(SDD_STATIONS.indexOf('knowledge-update') + 1);
  });

  it('maps every station to a skill that actually exists', () => {
    expect(Object.keys(STATION_SKILLS).sort()).toEqual([...SDD_STATIONS].sort());
    // Shape alone would pass `prospec-planning`; the formatter prints this
    // host-neutral identity, so it must name a real skill without a host sigil.
    const deployed = new Set(SKILL_DEFINITIONS.map((s) => s.name));
    for (const station of SDD_STATIONS) {
      expect(deployed, `station ${station} names a skill that is not deployed`).toContain(
        STATION_SKILLS[station],
      );
    }
  });

  it('routes the promote station at the backfill entry skill', () => {
    expect(STATION_SKILLS.promote).toBe('prospec-promote-backfill');
  });

  it('routes the knowledge-update station at the knowledge update skill', () => {
    expect(STATION_SKILLS['knowledge-update']).toBe('prospec-knowledge-update');
  });

});

/**
 * The next-station reference map is ADDITIVE on `ChangeRoute` (REQ-SERVICES-111):
 * a consumer written before it must still read every field it read before, and a
 * route without a map must be indistinguishable from the pre-change shape.
 */
describe('ChangeRoute next-station reference map', () => {
  const base: ChangeRoute = {
    name: 'add-auth',
    status: 'implemented',
    scale: 'standard',
    current: 'implement',
    next: 'review',
    code: 'REVIEW_PENDING',
    blockingGates: [],
    reasons: [],
  };

  it('is optional — a route without one keeps the pre-change shape', () => {
    expect(Object.hasOwn(base, 'nextReferenceMap')).toBe(false);
    expect(JSON.parse(JSON.stringify(base))).toEqual(base);
  });

  it('carries the canonical skill identity additively beside the optional path', () => {
    // Identity and path are separate fields on purpose: the identity is what a
    // host invokes, the path is only the fallback a file-reading host needs.
    const route: ChangeRoute = {
      ...base,
      nextSkill: STATION_SKILLS.review,
      nextSkillPath: '.claude/skills/prospec-review/SKILL.md',
    };
    expect(route.nextSkill).toBe('prospec-review');
    expect({ ...route, nextSkill: undefined, nextSkillPath: undefined }).toMatchObject(base);
  });

  it('accepts an identity with no resolvable path (no agent configured)', () => {
    const route: ChangeRoute = { ...base, nextSkill: STATION_SKILLS.review };
    expect(Object.hasOwn(route, 'nextSkillPath')).toBe(false);
    expect(route.nextSkill).toBe('prospec-review');
  });

  it('keeps both absent at a terminal route', () => {
    const terminal: ChangeRoute = {
      ...base,
      current: 'archive',
      next: null,
      code: 'TERMINAL',
    };
    expect(Object.hasOwn(terminal, 'nextSkill')).toBe(false);
    expect(Object.hasOwn(terminal, 'nextSkillPath')).toBe(false);
  });

  it('carries a phase, a deployed path, a purpose and the load kind', () => {
    const row: StationReferenceMapRow = {
      phase: 'Startup Loading',
      referencePath: '.claude/skills/prospec-review/references/review-format.md',
      purpose: 'the severity contract',
      loading: 'startup-mandatory',
    };
    const route: ChangeRoute = { ...base, nextReferenceMap: [row] };
    expect(route.nextReferenceMap).toEqual([row]);
    // Every other field keeps its meaning beside it.
    expect({ ...route, nextReferenceMap: undefined }).toMatchObject(base);
  });

  it('accepts an undecidable runtime condition on a row', () => {
    const row: StationReferenceMapRow = {
      phase: 'Review Lenses',
      referencePath: '.claude/skills/prospec-review/references/review-lenses-content.md',
      purpose: 'the lens criteria',
      loading: 'in-phase',
      conditionHint: 'a conditional lens applies to this diff',
    };
    expect(row.conditionHint).toBeTruthy();
  });
});

describe('isHumanHaltCode (REQ-TYPES-106)', () => {
  it('is true exactly for the human stop codes', () => {
    for (const code of HUMAN_HALT_CODES) expect(isHumanHaltCode(code)).toBe(true);
    expect(isHumanHaltCode('PLAN_VERIFIER_PENDING')).toBe(false);
    expect(isHumanHaltCode('TERMINAL')).toBe(false);
    expect(isHumanHaltCode('LIFECYCLE_NEXT')).toBe(false);
    expect(isHumanHaltCode('KNOWLEDGE_UNSYNCED')).toBe(false);
    expect(isHumanHaltCode('KNOWLEDGE_INPUT_INVALID')).toBe(true);
  });
});

describe('formatWorkflowReason (REQ-LIB-035)', () => {
  it('renders a reason as `<CODE>: <message> — <remediation>`', () => {
    expect(
      formatWorkflowReason({ code: 'KNOWLEDGE_INPUT_INVALID', message: 'm', remediation: 'r' }),
    ).toBe('KNOWLEDGE_INPUT_INVALID: m — r');
  });
});


// One resolver for a station name however it is written — the CLI's `--station`
// flag and a Constitution `stations:` token both pass through it, so a skill
// name declared in the file matches the same flag value.
describe('normalizeStationName', () => {
  it('resolves case, the prospec- prefix and skill names to the SDD_STATIONS member', () => {
    expect(normalizeStationName('plan')).toBe('plan');
    expect(normalizeStationName('Plan')).toBe('plan');
    expect(normalizeStationName('prospec-plan')).toBe('plan');
    expect(normalizeStationName('new-story')).toBe('story');
    expect(normalizeStationName('prospec-new-story')).toBe('story');
    expect(normalizeStationName('promote-backfill')).toBe('promote');
    expect(normalizeStationName(' Knowledge-Update ')).toBe('knowledge-update');
    for (const station of SDD_STATIONS) {
      expect(normalizeStationName(station)).toBe(station);
      expect(normalizeStationName(STATION_SKILLS[station])).toBe(station);
    }
  });

  it('refuses a name outside the station vocabulary', () => {
    expect(normalizeStationName('learn')).toBeNull();
    expect(normalizeStationName('all')).toBeNull();
    expect(normalizeStationName('bogus')).toBeNull();
    expect(normalizeStationName('')).toBeNull();
  });
});

it('keeps pending drafts outside the station order', () => {
  const report: import('../../../src/types/status.js').StatusReport = {
    clean: false, changes: [], errors: [],
    backfillDrafts: [{ name: 'sample', action: 'review-backfill-draft' }],
  };
  expect(normalizeStationName(report.backfillDrafts![0]!.action)).toBeNull();
});
