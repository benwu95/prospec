import { ESCALATION_GRANTED_RULE, ESCALATION_STOP_RULE } from '../../../src/types/cascade.js';
import { describe, it, expect } from 'vitest';
import { routeChange, resolveNextSkill, resolveNextSkillPath } from '../../../src/lib/status-router.js';
import { RELATED_MODULE_HALT_CONDITION } from '../../../src/lib/knowledge-sync.js';
import { requireTransition } from '../../../src/lib/workflow-admission.js';
import { reduceEscalationHistory } from '../../../src/lib/escalation.js';
import {
  SDD_STATIONS,
  STATION_SKILLS,
  ROUTE_TARGET_SKILLS,
  WORKFLOW_REASON_CODES,
  isHumanHaltCode,
  type ChangeRouteFacts,
  type WorkflowReason,
} from '../../../src/types/status.js';
import { CHANGE_SCALES, CHANGE_STATUSES, type QualityLogEntry } from '../../../src/types/change.js';

/**
 * The router is the executable copy of `_status-lifecycle.md` — every edge,
 * the quick skip, the backfill entry, and the no-status-transition stations
 * (review) are pinned here so a lifecycle edit that misses the router
 * (or vice versa) turns red.
 */

const UNSYNCED: WorkflowReason = {
  code: 'KNOWLEDGE_UNSYNCED',
  message: 'affected-module Knowledge is not synced — stale: services',
  remediation: 'run `prospec-knowledge-update`, then `prospec knowledge verify services`',
};
const INVALID: WorkflowReason = {
  code: 'KNOWLEDGE_INPUT_INVALID',
  message: 'knowledge-sync input no station repairs — non-canonical REQ id(s): REQ-LIB-01',
  remediation: 'rename each to REQ-{MODULE}-NNN',
};

function facts(overrides: Partial<ChangeRouteFacts> = {}): ChangeRouteFacts {
  return {
    name: 'test-change',
    status: 'story',
    scale: 'standard',
    hasTasks: false,
    codeTasksTotal: 0,
    codeTasksDone: 0,
    hasReviewProvenance: false,
    lastVerifyGrade: null,
    lastPlanVerifierResult: null,
    lastTasksVerifierResult: null,
    knowledgeSyncReasons: [],
    verifyBelowBarStreak: 0,
    planFlawsStreak: 0,
    tasksFlawsStreak: 0,
    maxStationRetries: 3,
    pauseAtPlan: false,
    planSignedOff: false,
    planChangedSinceVerifier: false,
    ...overrides,
  };
}

const halted = { attemptId: 'latest', mandatory: ['fix'], count: 1, limit: 1, halted: true };

it.each([1, 2])('requires a full audit for a newly authorized direction at limit %i', limit => {
  const direction = { state: 'verify' as const, selection: 'plan' as const, mandatory: [] };
  const confirmation = { ...halted, limit, halted: limit === 1 };
  const route = routeChange(facts({ status: 'plan', lastPlanVerifierResult: 'WARN', direction, confirmation }));
  expect(route.next).toBe(confirmation.halted ? null : 'plan');
  const gate = route.blockingGates.join(' ');
  expect(gate).toContain('full audit');
  expect(gate).not.toContain('scoped confirmation');
  expect(gate.includes('--resolve-attempt')).toBe(confirmation.halted);
  const log: QualityLogEntry[] = [{
    skill: 'prospec-plan', date: '2026-12-19', result: 'WARN', warnings: [], mandatory: ['fix'],
    verifier_verdict: 'WARN', verifier_kind: 'confirmation', attempt_id: 'latest', accepted: { request_id: 'latest' },
  }];
  const metadata = { status: 'plan' as const, quality_log: log, name: 'c', created_at: '2026-12-19' };
  expect(() => requireTransition(metadata, 'tasks', reduceEscalationHistory(log, 3), direction, limit))
    .toThrow(expect.objectContaining({ suggestion: gate }));
});

describe.each(['plan', 'tasks'] as const)('%s mandatory corrections', status => {
  const input = facts({ status, lastPlanVerifierResult: 'WARN', lastTasksVerifierResult: 'WARN', confirmation: halted });

  it.each([1, 2])('aligns routing and direct advancement at limit %i', limit => {
    const confirmation = { ...halted, limit, halted: limit === 1 };
    const route = routeChange({ ...input, confirmation });
    expect(route).toMatchObject({
      next: confirmation.halted ? null : status, confirmation,
      code: confirmation.halted ? 'AWAITING_HUMAN_VERIFIER_DECISION' : `${status.toUpperCase()}_VERIFIER_PENDING`,
    });
    const gate = route.blockingGates.join(' ');
    expect(gate).toContain(`prospec change log --skill prospec-${status} --verifier-report <file>`);
    expect(gate.includes('--resolve-attempt')).toBe(confirmation.halted);
    expect(gate.includes('--resolution')).toBe(confirmation.halted);
    const entry = (id: string, kind: 'full' | 'confirmation'): QualityLogEntry => ({
      skill: `prospec-${status}`, date: '2026-12-19', result: 'WARN', verifier_verdict: 'WARN', warnings: [],
      verifier_kind: kind, mandatory: ['fix'], attempt_id: id, accepted: { request_id: id },
    });
    const log = [entry('first', 'full'), entry('latest', 'confirmation')];
    const metadata = { status, quality_log: log, name: 'c', created_at: '2026-12-19' };
    const target = status === 'plan' ? 'tasks' : 'implemented';
    expect(() => requireTransition(metadata, target, reduceEscalationHistory(log, 3), { state: 'unneeded' }, limit))
      .toThrow(expect.objectContaining({ suggestion: gate }));
  });

  it('keeps escalation, failure and an outstanding choice ahead of the confirmation limit', () => {
    const entry: QualityLogEntry = { skill: `prospec-${status}`, date: '2026-12-19', result: 'FAIL', verifier_verdict: 'FLAWS', warnings: [] };
    const escalationHistory = reduceEscalationHistory([entry], 1);
    expect(routeChange({ ...input, escalationHistory }).code).toBe('ESCALATE_TO_HUMAN');
    expect(routeChange({ ...input, lastPlanVerifierResult: 'FAIL', lastTasksVerifierResult: 'FAIL' }).code)
      .toBe(`${status.toUpperCase()}_VERIFIER_FAILED`);
    if (status === 'plan') {
      expect(routeChange({ ...input, direction: { state: 'choice' } }).code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
      expect(routeChange({ ...input, direction: { state: 'verify' } }).code).toBe('AWAITING_HUMAN_VERIFIER_DECISION');
      expect(routeChange({ ...input, scale: 'quick' }).next).toBe('tasks');
    }
    expect(routeChange({ ...input, scale: 'backfill' }).next).toBe('promote');
  });
});

describe('status-router — lifecycle edges', () => {
  it.each(['quick', 'backfill'] as const)('routes blocked %s retry to exploration before a scale skip', (scale) => {
    expect(routeChange(facts({ scale, premise: { state: 'blocked', findings: ['retry_difference'], remedy: 'repair', limitation: '' } }))).toMatchObject({ next: 'explore', code: 'PREMISE_INCOMPLETE' });
  });
  it('treats abandoned as terminal even with an incomplete premise', () => {
    const route = routeChange(facts({ status: 'abandoned', premise: { state: 'blocked', findings: ['missing'], remedy: 'repair', limitation: '' } }));
    expect(route).toMatchObject({ next: null, code: 'TERMINAL', blockingGates: [] });
  });
  it('story (standard) → plan', () => {
    const route = routeChange(facts());
    expect(route.current).toBe('story');
    expect(route.next).toBe('plan');
    expect(route.blockingGates.join(' ')).toContain('plan.md + delta-spec.md');
  });

  it('story (full) → plan', () => {
    expect(routeChange(facts({ scale: 'full' })).next).toBe('plan');
  });

  it('story (quick) → tasks: the single legal skip, plan never demanded', () => {
    const route = routeChange(facts({ scale: 'quick' }));
    expect(route.next).toBe('tasks');
    expect(route.reasons.join(' ')).toContain('legal skip');
    // False-block audit (PB-002): the quick path must not gate on plan.md.
    expect(route.blockingGates.join(' ')).not.toContain('plan.md');
  });

  it.each(['standard', 'full', 'quick'] as const)('holds missing verdicts only for applicable stations at %s', scale => {
    for (const status of ['plan', 'tasks'] as const) {
      const route = routeChange(facts({ scale, status }));
      if (status === 'plan' && scale === 'quick') {
        expect(route.next).toBe('tasks');
        continue;
      }
      expect(route).toMatchObject({ next: status, code: status === 'plan' ? 'PLAN_VERIFIER_PENDING' : 'TASKS_VERIFIER_PENDING' });
      expect(route.blockingGates.join(' ')).toContain(`prospec change log --skill prospec-${status} --verifier-report <file>`);
      expect(route.reasons.join(' ')).not.toMatch(/sign-off pause enabled/);
    }
  });

  it('plan → tasks with code LIFECYCLE_NEXT', () => {
    const route = routeChange(facts({ status: 'plan', lastPlanVerifierResult: 'PASS' }));
    expect(route.current).toBe('plan');
    expect(route.next).toBe('tasks');
    expect(route.code).toBe('LIFECYCLE_NEXT');
  });

  it('tasks → implement with the checkbox completion gate', () => {
    const route = routeChange(
      facts({ status: 'tasks', lastTasksVerifierResult: 'PASS', hasTasks: true, codeTasksTotal: 10, codeTasksDone: 4 }),
    );
    expect(route.current).toBe('tasks');
    expect(route.next).toBe('implement');
    expect(route.blockingGates.join(' ')).toContain('4/10');
    expect(route.blockingGates.join(' ')).toContain('[M]/[V]');
  });

  it('tasks with a missing tasks.md surfaces the gap instead of passing vacuously', () => {
    const route = routeChange(facts({ status: 'tasks', lastTasksVerifierResult: 'PASS', hasTasks: false }));
    expect(route.blockingGates.join(' ')).toContain('tasks.md not found');
  });

  it('tasks with zero code tasks is an honest empty gate, never "all done"', () => {
    const route = routeChange(facts({ status: 'tasks', lastTasksVerifierResult: 'PASS', hasTasks: true, codeTasksTotal: 0 }));
    expect(route.blockingGates.join(' ')).toContain('no code tasks');
  });

  it('implemented without review_provenance → review (workflow order, not status)', () => {
    const route = routeChange(facts({ status: 'implemented' }));
    expect(route.current).toBe('implement');
    expect(route.next).toBe('review');
    expect(route.reasons.join(' ')).toContain('owns no status transition');
  });

  it('implemented with review_provenance → verify with the S/A gate', () => {
    const route = routeChange(facts({ status: 'implemented', hasReviewProvenance: true }));
    expect(route.next).toBe('verify');
    expect(route.blockingGates.join(' ')).toContain('grade S or A');
  });

  for (const grade of ['B', 'C', 'D'] as const) {
    it(`implemented with a prior verify grade ${grade} points back at verify with the fix reason`, () => {
      const route = routeChange(
        facts({ status: 'implemented', hasReviewProvenance: true, lastVerifyGrade: grade }),
      );
      expect(route.next).toBe('verify');
      expect(route.reasons.join(' ')).toContain(`grade ${grade} did not advance`);
    });
  }

  it('implemented with a prior grade A carries no fix reason', () => {
    const route = routeChange(
      facts({ status: 'implemented', hasReviewProvenance: true, lastVerifyGrade: 'A' }),
    );
    expect(route.reasons.join(' ')).not.toContain('did not advance');
  });

  // REQ-LIB-035 (#411): Knowledge syncs before the review baseline and the final
  // test record, so an unreviewed implemented change checks its knowledge-sync
  // reasons before it is routed to review.
  it('implemented without review_provenance and only UNSYNCED reasons → knowledge-update', () => {
    const route = routeChange(facts({ status: 'implemented', knowledgeSyncReasons: [UNSYNCED] }));
    expect(route.current).toBe('implement');
    expect(route.next).toBe('knowledge-update');
    expect(route.code).toBe('KNOWLEDGE_UNSYNCED');
    expect(route.blockingGates.join(' ')).toContain('Knowledge synced');
    expect(route.reasons.join(' ')).toContain('status `implemented`');
    expect(route.reasons.join(' ')).toContain('prospec-knowledge-update is the next station');
    expect(route.reasons).toContain(`KNOWLEDGE_UNSYNCED: ${UNSYNCED.message} — ${UNSYNCED.remediation}`);
  });

  it('implemented without review_provenance and any other reason → KNOWLEDGE_INPUT_INVALID halt, checked before the UNSYNCED route', () => {
    const other: WorkflowReason = { code: 'CHECK_UNPROVABLE', message: 'm', remediation: 'r' };
    for (const knowledgeSyncReasons of [[INVALID], [INVALID, UNSYNCED], [UNSYNCED, other]]) {
      const route = routeChange(facts({ status: 'implemented', knowledgeSyncReasons }));
      expect(route.current).toBe('implement');
      expect(route.next).toBeNull();
      expect(route.code).toBe('KNOWLEDGE_INPUT_INVALID');
      expect(route.blockingGates.join(' ')).toContain(RELATED_MODULE_HALT_CONDITION);
      expect(route.reasons.join(' ')).toContain('status `implemented` — a knowledge-sync input no station repairs blocks review');
      for (const reason of knowledgeSyncReasons) {
        expect(route.reasons).toContain(`${reason.code}: ${reason.message} — ${reason.remediation}`);
      }
    }
  });

  it('implemented with review_provenance routes to verify whatever the knowledge-sync reasons — verified and archive are the backstop', () => {
    for (const knowledgeSyncReasons of [[], [UNSYNCED], [INVALID], [INVALID, UNSYNCED]]) {
      const route = routeChange(facts({ status: 'implemented', hasReviewProvenance: true, knowledgeSyncReasons }));
      expect(route.next).toBe('verify');
      expect(route.code).toBe('VERIFY_PENDING');
    }
  });

  it('a backfill change at implemented is routed by the same knowledge-sync rules before review', () => {
    expect(routeChange(facts({ status: 'implemented', scale: 'backfill', knowledgeSyncReasons: [UNSYNCED] })).next).toBe('knowledge-update');
    const synced = routeChange(facts({ status: 'implemented', scale: 'backfill' }));
    expect(synced.current).toBe('promote');
    expect(synced.next).toBe('review');
  });

  it('verified without knowledge sync → knowledge-update with sync gate', () => {
    const route = routeChange(facts({ status: 'verified', knowledgeSyncReasons: [UNSYNCED] }));
    expect(route.current).toBe('verify');
    expect(route.next).toBe('knowledge-update');
    expect(route.code).toBe('KNOWLEDGE_UNSYNCED');
    expect(route.blockingGates.join(' ')).toContain('Knowledge synced');
    expect(route.reasons.join(' ')).toContain('prospec-knowledge-update is the next station');
    expect(route.reasons).toContain(`KNOWLEDGE_UNSYNCED: ${UNSYNCED.message} — ${UNSYNCED.remediation}`);
  });

  // REQ-LIB-035 / #310: knowledge-update repairs none of these inputs, so routing
  // there would loop; the route names a human halt and every gap's own remedy.
  it('verified with a knowledge-sync input no station repairs → KNOWLEDGE_INPUT_INVALID halt', () => {
    for (const knowledgeSyncReasons of [[INVALID], [INVALID, UNSYNCED]]) {
      const route = routeChange(facts({ status: 'verified', knowledgeSyncReasons }));
      expect(route.current).toBe('verify');
      expect(route.next).toBeNull();
      expect(route.code).toBe('KNOWLEDGE_INPUT_INVALID');
      expect(route.blockingGates.join(' ')).toMatch(/REQ id/);
      expect(route.blockingGates.join(' ')).toContain('module-map.yaml');
      expect(route.blockingGates.join(' ')).toContain('related_modules');
      expect(route.blockingGates.join(' ')).toContain('scope declared');
      expect(route.blockingGates.join(' ')).toContain(RELATED_MODULE_HALT_CONDITION);
      for (const reason of knowledgeSyncReasons) {
        // each reason keeps its own code — the formatter prefixes every line with the route's
        expect(route.reasons).toContain(`${reason.code}: ${reason.message} — ${reason.remediation}`);
      }
    }
  });

  // Only KNOWLEDGE_UNSYNCED is knowledge-update's to repair: any other code fails closed to the halt.
  it('verified with a knowledge-sync reason of any other code halts rather than routing to knowledge-update', () => {
    const other: WorkflowReason = { code: 'CHECK_UNPROVABLE', message: 'm', remediation: 'r' };
    for (const knowledgeSyncReasons of [[other], [UNSYNCED, other]]) {
      const route = routeChange(facts({ status: 'verified', knowledgeSyncReasons }));
      expect(route.next).toBeNull();
      expect(route.code).toBe('KNOWLEDGE_INPUT_INVALID');
    }
  });

  it('verified with knowledge sync → archive with the Knowledge-sync gate', () => {
    const route = routeChange(facts({ status: 'verified', knowledgeSyncReasons: [] }));
    expect(route.current).toBe('verify');
    expect(route.next).toBe('archive');
    expect(route.blockingGates.join(' ')).toContain('Knowledge synced');
  });

  // `verified` is inside PROVENANCE_AUDITED_STATUSES, so both provenance gates are
  // live on the verified→archive edge. Omitting them under-reported the blocking set
  // for exactly the state that widening the audit scope exists to guard.
  // Equivalent commits preserve both records; changed inputs require revalidation.
  it('verified declares the provenance gates and names the re-record remedy', () => {
    const gates = routeChange(facts({ status: 'verified' })).blockingGates.join(' ');
    expect(gates).toContain('provenance');
    expect(gates).toContain('re-record');
  });

  // --- issue #266: the latest grade, not the persisted status, decides (REQ-LIB-035) ---

  for (const grade of ['B', 'C', 'D'] as const) {
    it(`verified re-verified to ${grade} routes back to verify (status stays verified), ahead of knowledge sync`, () => {
      for (const knowledgeSyncReasons of [[], [UNSYNCED], [INVALID]]) {
        const route = routeChange(facts({ status: 'verified', lastVerifyGrade: grade, knowledgeSyncReasons }));
        expect(route.status).toBe('verified');
        expect(route.next).toBe('verify');
        expect(route.code).toBe('VERIFY_GRADE_BELOW_BAR');
        expect(route.reasons.join(' ')).toContain(`grade is ${grade}`);
        expect(route.reasons.join(' ')).toContain('re-run prospec-verify');
      }
    });
  }

  for (const grade of ['S', 'A', null] as const) {
    it(`verified with latest grade ${grade ?? 'none'} keeps the knowledge-update / archive edges`, () => {
      expect(routeChange(facts({ status: 'verified', lastVerifyGrade: grade, knowledgeSyncReasons: [UNSYNCED] })).next).toBe('knowledge-update');
      expect(routeChange(facts({ status: 'verified', lastVerifyGrade: grade, knowledgeSyncReasons: [INVALID] })).next).toBeNull();
      const synced = routeChange(facts({ status: 'verified', lastVerifyGrade: grade, knowledgeSyncReasons: [] }));
      expect(synced.next).toBe('archive');
      expect(synced.code).toBe('LIFECYCLE_NEXT');
    });
  }

  it('plan with a recorded verifier FAIL routes back to plan, ahead of tasks', () => {
    const route = routeChange(facts({ status: 'plan', lastPlanVerifierResult: 'FAIL' }));
    expect(route.next).toBe('plan');
    expect(route.code).toBe('PLAN_VERIFIER_FAILED');
    expect(route.blockingGates.join(' ')).toContain('--verifier-report');
  });

  it('plan/tasks verifier gates name only a recorded verifier report', () => {
    const verifierRoutes = [
      facts({ status: 'plan', lastPlanVerifierResult: 'FAIL' }),
      facts({ status: 'plan', lastPlanVerifierResult: 'FAIL', planFlawsStreak: 3, maxStationRetries: 3 }),
      facts({ status: 'tasks', lastTasksVerifierResult: 'FAIL', hasTasks: true, codeTasksTotal: 3 }),
      facts({ status: 'tasks', lastTasksVerifierResult: 'FAIL', tasksFlawsStreak: 3, maxStationRetries: 3, hasTasks: true, codeTasksTotal: 3 }),
    ].map(routeChange);
    const planGate = 'Architecture Verifier PASS/WARN recorded via `prospec change log --skill prospec-plan --verifier-report <file>`';
    const tasksGate = 'Task Verifier PASS/WARN recorded via `prospec change log --skill prospec-tasks --verifier-report <file>`';
    expect(verifierRoutes.map((route) => [route.code, route.blockingGates])).toEqual([
      ['PLAN_VERIFIER_FAILED', [planGate]],
      ['ESCALATE_TO_HUMAN', [planGate]],
      ['TASKS_VERIFIER_FAILED', [tasksGate]],
      ['ESCALATE_TO_HUMAN', [tasksGate]],
    ]);
  });

  it('plan with a recorded verifier PASS or WARN advances normally', () => {
    for (const result of ['PASS', 'WARN'] as const) {
      expect(routeChange(facts({ status: 'plan', lastPlanVerifierResult: result })).next).toBe('tasks');
    }
  });

  it('tasks with a recorded verifier FAIL routes back to tasks', () => {
    const route = routeChange(facts({ status: 'tasks', lastTasksVerifierResult: 'FAIL', hasTasks: true, codeTasksTotal: 3 }));
    expect(route.next).toBe('tasks');
    expect(route.code).toBe('TASKS_VERIFIER_FAILED');
    for (const result of ['PASS', 'WARN'] as const) {
      expect(routeChange(facts({ status: 'tasks', lastTasksVerifierResult: result })).next).toBe('implement');
    }
  });

  it('a plan verifier FAIL does not leak into other statuses', () => {
    expect(routeChange(facts({ status: 'tasks', lastPlanVerifierResult: 'FAIL', lastTasksVerifierResult: 'PASS' })).next).toBe('implement');
    expect(routeChange(facts({ status: 'story', lastPlanVerifierResult: 'FAIL' })).next).toBe('plan');
  });

  it('archived is terminal — next is null, periodic learn applies', () => {
    const route = routeChange(facts({ status: 'archived' }));
    expect(route.next).toBeNull();
    expect(route.reasons.join(' ')).toContain('prospec-learn');
  });
});

describe('status-router — escalation bounds on consecutive failures (REQ-LIB-035, REQ-TESTS-122)', () => {
  describe('plan verifier failure loop', () => {
    it('routes back to plan when planFlawsStreak is below maxStationRetries (N-1)', () => {
      const route = routeChange(
        facts({
          status: 'plan',
          lastPlanVerifierResult: 'FAIL',
          planFlawsStreak: 2,
          maxStationRetries: 3,
        }),
      );
      expect(route.next).toBe('plan');
      expect(route.code).toBe('PLAN_VERIFIER_FAILED');
    });

    it('escalates to human when planFlawsStreak reaches maxStationRetries (N)', () => {
      const route = routeChange(
        facts({
          status: 'plan',
          lastPlanVerifierResult: 'FAIL',
          planFlawsStreak: 3,
          maxStationRetries: 3,
        }),
      );
      expect(route.next).toBeNull();
      expect(route.code).toBe('ESCALATE_TO_HUMAN');
      expect(route.reasons.join(' ')).toContain('failed 3 consecutive times (limit: 3)');
      expect(route.reasons.join(' ')).toContain('escalating to human');
      expect(route.blockingGates.join(' ')).toContain('Architecture Verifier PASS/WARN recorded');
    });

    it('escalates to human when planFlawsStreak exceeds maxStationRetries (N+1)', () => {
      const route = routeChange(
        facts({
          status: 'plan',
          lastPlanVerifierResult: 'FAIL',
          planFlawsStreak: 4,
          maxStationRetries: 3,
        }),
      );
      expect(route.next).toBeNull();
      expect(route.code).toBe('ESCALATE_TO_HUMAN');
    });

    it('respects a custom maxStationRetries bound', () => {
      const routeBelow = routeChange(
        facts({
          status: 'plan',
          lastPlanVerifierResult: 'FAIL',
          planFlawsStreak: 4,
          maxStationRetries: 5,
        }),
      );
      expect(routeBelow.next).toBe('plan');
      expect(routeBelow.code).toBe('PLAN_VERIFIER_FAILED');

      const routeAtLimit = routeChange(
        facts({
          status: 'plan',
          lastPlanVerifierResult: 'FAIL',
          planFlawsStreak: 5,
          maxStationRetries: 5,
        }),
      );
      expect(routeAtLimit.next).toBeNull();
      expect(routeAtLimit.code).toBe('ESCALATE_TO_HUMAN');
    });

    it('does not escalate when lastPlanVerifierResult is not FAIL, even if streak is high', () => {
      for (const result of ['PASS', 'WARN', null] as const) {
        const route = routeChange(
          facts({
            status: 'plan',
            lastPlanVerifierResult: result,
            planFlawsStreak: 10,
            maxStationRetries: 3,
          }),
        );
        expect(route.next).toBe(result === null ? 'plan' : 'tasks');
        expect(route.code).not.toBe('ESCALATE_TO_HUMAN');
      }
    });
  });

  describe('tasks verifier failure loop', () => {
    it('routes back to tasks when tasksFlawsStreak is below maxStationRetries (N-1)', () => {
      const route = routeChange(
        facts({
          status: 'tasks',
          lastTasksVerifierResult: 'FAIL',
          tasksFlawsStreak: 2,
          maxStationRetries: 3,
          hasTasks: true,
          codeTasksTotal: 3,
        }),
      );
      expect(route.next).toBe('tasks');
      expect(route.code).toBe('TASKS_VERIFIER_FAILED');
    });

    it('escalates to human when tasksFlawsStreak reaches maxStationRetries (N)', () => {
      const route = routeChange(
        facts({
          status: 'tasks',
          lastTasksVerifierResult: 'FAIL',
          tasksFlawsStreak: 3,
          maxStationRetries: 3,
          hasTasks: true,
          codeTasksTotal: 3,
        }),
      );
      expect(route.next).toBeNull();
      expect(route.code).toBe('ESCALATE_TO_HUMAN');
      expect(route.reasons.join(' ')).toContain('failed 3 consecutive times (limit: 3)');
      expect(route.reasons.join(' ')).toContain('escalating to human');
      expect(route.blockingGates.join(' ')).toContain('Task Verifier PASS/WARN recorded');
    });

    it('escalates to human when tasksFlawsStreak exceeds maxStationRetries (N+1)', () => {
      const route = routeChange(
        facts({
          status: 'tasks',
          lastTasksVerifierResult: 'FAIL',
          tasksFlawsStreak: 5,
          maxStationRetries: 3,
        }),
      );
      expect(route.next).toBeNull();
      expect(route.code).toBe('ESCALATE_TO_HUMAN');
    });

    it('respects a custom maxStationRetries bound', () => {
      const routeBelow = routeChange(
        facts({
          status: 'tasks',
          lastTasksVerifierResult: 'FAIL',
          tasksFlawsStreak: 1,
          maxStationRetries: 2,
        }),
      );
      expect(routeBelow.next).toBe('tasks');
      expect(routeBelow.code).toBe('TASKS_VERIFIER_FAILED');

      const routeAtLimit = routeChange(
        facts({
          status: 'tasks',
          lastTasksVerifierResult: 'FAIL',
          tasksFlawsStreak: 2,
          maxStationRetries: 2,
        }),
      );
      expect(routeAtLimit.next).toBeNull();
      expect(routeAtLimit.code).toBe('ESCALATE_TO_HUMAN');
    });

    it('does not escalate when lastTasksVerifierResult is not FAIL, even if streak is high', () => {
      for (const result of ['PASS', 'WARN', null] as const) {
        const route = routeChange(
          facts({
            status: 'tasks',
            lastTasksVerifierResult: result,
            tasksFlawsStreak: 10,
            maxStationRetries: 3,
            hasTasks: true,
            codeTasksTotal: 3,
          }),
        );
        expect(route.next).toBe(result === null ? 'tasks' : 'implement');
        expect(route.code).not.toBe('ESCALATE_TO_HUMAN');
      }
    });
  });

  describe('verify below-bar loop at status: implemented', () => {
    for (const grade of ['B', 'C', 'D'] as const) {
      it(`routes back to verify for grade ${grade} when streak is below limit (N-1)`, () => {
        const route = routeChange(
          facts({
            status: 'implemented',
            hasReviewProvenance: true,
            lastVerifyGrade: grade,
            verifyBelowBarStreak: 2,
            maxStationRetries: 3,
          }),
        );
        expect(route.next).toBe('verify');
        expect(route.code).not.toBe('ESCALATE_TO_HUMAN');
      });

      it(`escalates to human for grade ${grade} when streak reaches limit (N)`, () => {
        const route = routeChange(
          facts({
            status: 'implemented',
            hasReviewProvenance: true,
            lastVerifyGrade: grade,
            verifyBelowBarStreak: 3,
            maxStationRetries: 3,
          }),
        );
        expect(route.next).toBeNull();
        expect(route.code).toBe('ESCALATE_TO_HUMAN');
        expect(route.reasons.join(' ')).toContain(
          `below-bar grades 3 consecutive times (limit: 3, latest: ${grade})`,
        );
      });
    }

    it('does not escalate for passing grades S/A even if streak is set', () => {
      for (const grade of ['S', 'A'] as const) {
        const route = routeChange(
          facts({
            status: 'implemented',
            hasReviewProvenance: true,
            lastVerifyGrade: grade,
            verifyBelowBarStreak: 3,
            maxStationRetries: 3,
          }),
        );
        expect(route.next).toBe('verify');
        expect(route.code).not.toBe('ESCALATE_TO_HUMAN');
      }
    });
  });

  describe('verify below-bar loop at status: verified', () => {
    for (const grade of ['B', 'C', 'D'] as const) {
      it(`routes back to verify for grade ${grade} when streak is below limit (N-1)`, () => {
        const route = routeChange(
          facts({
            status: 'verified',
            lastVerifyGrade: grade,
            verifyBelowBarStreak: 2,
            maxStationRetries: 3,
          }),
        );
        expect(route.next).toBe('verify');
        expect(route.code).toBe('VERIFY_GRADE_BELOW_BAR');
      });

      it(`escalates to human for grade ${grade} when streak reaches limit (N)`, () => {
        const route = routeChange(
          facts({
            status: 'verified',
            lastVerifyGrade: grade,
            verifyBelowBarStreak: 3,
            maxStationRetries: 3,
          }),
        );
        expect(route.next).toBeNull();
        expect(route.code).toBe('ESCALATE_TO_HUMAN');
        expect(route.reasons.join(' ')).toContain(
          `below-bar grades 3 consecutive times (limit: 3, latest: ${grade})`,
        );
        expect(route.blockingGates.join(' ')).toContain('fresh grade S or A');
      });
    }

    it('does not escalate for passing grades S/A or null, even if streak is set', () => {
      for (const grade of ['S', 'A', null] as const) {
        const route = routeChange(
          facts({
            status: 'verified',
            lastVerifyGrade: grade,
            verifyBelowBarStreak: 5,
            maxStationRetries: 3,
          }),
        );
        expect(route.next).toBe('archive');
        expect(route.code).not.toBe('ESCALATE_TO_HUMAN');
      }
    });
  });
});


describe('status-router — opt-in plan sign-off pause (REQ-LIB-087)', () => {
  const atPlan = (overrides: Partial<ChangeRouteFacts> = {}) =>
    facts({ status: 'plan', scale: 'full', pauseAtPlan: true, lastPlanVerifierResult: 'PASS', ...overrides });

  it.each([null, 'PASS', 'WARN'] as const)('requires a direction before auditing even with a prior %s', (verdict) => {
    const route = routeChange(atPlan({ lastPlanVerifierResult: verdict }));
    expect(route).toMatchObject({ next: null, current: 'plan', code: 'AWAITING_HUMAN_PLAN_SIGNOFF' });
    expect(route.blockingGates.join(' ')).toContain('change direction --request');
    expect(route.blockingGates.join(' ')).not.toMatch(/--signoff|--verifier-report/);
  });

  it('no pause + full → tasks, exactly as before', () => {
    const route = routeChange(atPlan({ pauseAtPlan: false }));
    expect(route.next).toBe('tasks');
    expect(route.code).toBe('LIFECYCLE_NEXT');
    expect(route.reasons).toEqual(['status `plan` — next station per lifecycle order']);
  });

  it('replaces a stale direction even after disabling routine pauses', () => {
    const route = routeChange(atPlan({ pauseAtPlan: false, direction: { state: 'choice', stale: true, selection: 'option-b' } }));
    expect(route.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    expect(route.blockingGates.join(' ')).toContain('--new-decision');
  });

  it('asks for candidate repair before authorization', () => {
    const route = routeChange(atPlan({ direction: { state: 'choice', invalidComparison: true } }));
    expect(route.blockingGates.join(' ')).toContain('validate candidates');
  });

  it('pause + a scale without plan.md → routing unchanged', () => {
    for (const scale of ['quick', 'backfill'] as const) {
      const paused = routeChange(atPlan({ scale }));
      const unpaused = routeChange(atPlan({ scale, pauseAtPlan: false }));
      expect(paused, scale).toEqual(unpaused);
      expect(paused.code, scale).not.toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    }
  });

  it.each(['standard', 'full'] as const)('keeps %s authorization across plan edits and required corrections', scale => {
    for (const mandatory of [[], ['resolve inconsistency']]) {
      const direction = { state: 'verify', selection: 'plan', mandatory } as const;
      const route = routeChange(atPlan({ scale, planChangedSinceVerifier: true, direction }));
      expect(route).toMatchObject({ next: 'plan', code: 'PLAN_VERIFIER_PENDING', direction });
      expect(route.blockingGates.join(' ')).toContain('--verifier-report');
      if (mandatory.length) expect(route.reasons.join(' ')).toContain('confirmation');
    }
    expect(routeChange(atPlan({ scale, direction: { state: 'complete' } })).next).toBe('tasks');
  });

  it('a fresh sign-off releases the pause to tasks', () => {
    const route = routeChange(atPlan({ planSignedOff: true }));
    expect(route.next).toBe('tasks');
    expect(route.code).toBe('LIFECYCLE_NEXT');
    expect(route.reasons.join(' ')).toContain('plan sign-off recorded');
  });

  it('returns to plan for the first audit once authorized', () => {
    const route = routeChange(atPlan({ lastPlanVerifierResult: null, direction: { state: 'verify' } }));
    expect(route).toMatchObject({ next: 'plan', code: 'PLAN_VERIFIER_PENDING' });
    expect(route.blockingGates.join(' ')).toContain('--verifier-report');
  });

  it('a verifier FAIL outranks the pause, and escalation outranks the route-back', () => {
    const failed = routeChange(atPlan({ lastPlanVerifierResult: 'FAIL', planFlawsStreak: 1 }));
    expect(failed.code).toBe('PLAN_VERIFIER_FAILED');
    expect(failed.blockingGates[0]).toContain('change direction');
    expect(routeChange(atPlan({ lastPlanVerifierResult: 'FAIL', planFlawsStreak: 3 })).code).toBe('ESCALATE_TO_HUMAN');
  });

  it('the pause precedes tasks; after the sign-off the route continues to tasks', () => {
    expect(routeChange(atPlan()).code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    const signed = routeChange(atPlan({ planSignedOff: true }));
    expect(signed.next).toBe('tasks');
    expect(signed.code).toBe('LIFECYCLE_NEXT');
  });

  it('never applies outside status plan', () => {
    for (const status of ['story', 'tasks', 'implemented', 'verified'] as const) {
      const paused = routeChange(atPlan({ status }));
      expect(paused, status).toEqual(routeChange(atPlan({ status, pauseAtPlan: false })));
    }
  });
});

describe('status-router — backfill entry (never a skipped station)', () => {
  it('backfill at implemented is a legal entry, not a skip', () => {
    const route = routeChange(facts({ status: 'implemented', scale: 'backfill' }));
    expect(route.next).toBe('review');
    const text = route.reasons.join(' ');
    expect(text).toContain('legal lifecycle entry');
    expect(text).toContain('not a skipped station');
  });

  it('backfill with review done routes to verify like any other change', () => {
    const route = routeChange(
      facts({ status: 'implemented', scale: 'backfill', hasReviewProvenance: true }),
    );
    expect(route.next).toBe('verify');
    expect(route.reasons.join(' ')).toContain('legal lifecycle entry');
  });

  it('backfill never gates on the plan/tasks artifacts it legitimately lacks', () => {
    const route = routeChange(
      facts({ status: 'implemented', scale: 'backfill', hasTasks: false }),
    );
    const text = route.blockingGates.join(' ');
    expect(text).not.toContain('plan.md');
    expect(text).not.toContain('tasks.md');
  });
});

describe('status-router — an unfinished promotion routes to promote, never to a station that refuses it', () => {
  // Reachable state: /prospec-promote-backfill runs `change story` → `change scale
  // backfill` → `change status implemented`; interrupted between the last two, the
  // change sits at a pre-implemented status with no plan and no task list.
  it.each(['story', 'plan', 'tasks'] as const)(
    'backfill at %s routes to promote',
    (status) => {
      const route = routeChange(facts({ status, scale: 'backfill' }));
      expect(route.next).toBe('promote');
      expect(route.blockingGates.join(' ')).toContain('validate promote-scaffold');
      expect(route.reasons.join(' ')).toContain('the lifecycle entry is the promotion itself');
      // Never name a station the CLI refuses for this scale.
      expect(route.blockingGates.join(' ')).not.toContain('plan.md + delta-spec.md');
    },
  );

  it('stops routing to promote once the promotion has landed at implemented', () => {
    expect(routeChange(facts({ status: 'implemented', scale: 'backfill' })).next).toBe('review');
  });

  // `implemented` normally marks `implement` as the completed station, but a scale
  // with no task list never ran it — its `implemented` came from the promotion.
  it('credits promote, not implement, as the completed station for a landed backfill', () => {
    expect(routeChange(facts({ status: 'implemented', scale: 'backfill' })).current).toBe(
      'promote',
    );
    for (const scale of ['quick', 'standard', 'full'] as const) {
      expect(routeChange(facts({ status: 'implemented', scale })).current).toBe('implement');
    }
  });

  it('never routes quick to promote — quick has a tasks station', () => {
    for (const status of ['story', 'plan', 'tasks'] as const) {
      expect(routeChange(facts({ status, scale: 'quick' })).next).not.toBe('promote');
    }
  });
});

describe('status-router — full status × scale matrix stays lifecycle-consistent', () => {
  // Every combination routes without throwing and lands on a station the
  // lifecycle order permits from that status. `backfill`/`quick` specifics are
  // pinned above; this guards the whole input space against regressions.
  // Keyed by BOTH axes: a per-status union would let a wrong scale reach a station
  // that is legal for some other scale at that status (widening `tasks` to accept
  // `promote` once left `full × tasks` unpinned entirely).
  const NEXT_BY_STATUS_SCALE: Record<string, Record<string, string | null>> = {
    story: { quick: 'tasks', standard: 'plan', full: 'plan', backfill: 'promote' },
    plan: { quick: 'tasks', standard: 'plan', full: 'plan', backfill: 'promote' },
    tasks: { quick: 'tasks', standard: 'tasks', full: 'tasks', backfill: 'promote' },
    implemented: { quick: 'review', standard: 'review', full: 'review', backfill: 'review' },
    verified: { quick: 'archive', standard: 'archive', full: 'archive', backfill: 'archive' },
    archived: { quick: null, standard: null, full: null, backfill: null },
    abandoned: { quick: null, standard: null, full: null, backfill: null },
  };

  for (const status of CHANGE_STATUSES) {
    for (const scale of CHANGE_SCALES) {
      it(`${status} × ${scale} routes to exactly its lifecycle-legal next station`, () => {
        const route = routeChange(facts({ status, scale }));
        expect(route.next).toBe(NEXT_BY_STATUS_SCALE[status]![scale]);
        expect(route.reasons.length).toBeGreaterThan(0);
        // every placement carries a stable, registered code (REQ-TYPES-070)
        expect(WORKFLOW_REASON_CODES).toContain(route.code);
      });
    }
  }

  // REQ-TYPES-106: a non-archived route that names no station always names a human
  // halt, so `status` and the cascade can never read a change awaiting a human as
  // terminal. Crossed with every fact that can empty `next`.
  it('routes every non-archived null next to a HUMAN_HALT_CODES code', () => {
    const halts = new Set<string>();
    for (const status of CHANGE_STATUSES) {
      if (status === 'archived' || status === 'abandoned') continue;
      for (const scale of CHANGE_SCALES) {
        for (const pauseAtPlan of [false, true]) {
          for (const planSignedOff of [false, true]) {
           for (const planChangedSinceVerifier of [false, true]) {
            for (const lastPlanVerifierResult of [null, 'PASS', 'WARN', 'FAIL'] as const) {
              for (const streak of [0, 3]) {
                for (const knowledgeSyncReasons of [[], [UNSYNCED], [INVALID]]) {
                  for (const confirmation of [undefined, halted]) {
                    const route = routeChange(facts({
                      confirmation,
                      status, scale, pauseAtPlan, planSignedOff, planChangedSinceVerifier, lastPlanVerifierResult,
                      lastTasksVerifierResult: lastPlanVerifierResult,
                      planFlawsStreak: streak, tasksFlawsStreak: streak, verifyBelowBarStreak: streak,
                      lastVerifyGrade: streak > 0 ? 'C' : null, maxStationRetries: 3, knowledgeSyncReasons,
                    }));
                    if (route.next !== null) continue;
                    halts.add(route.code);
                    expect(isHumanHaltCode(route.code), `${status} × ${scale} → ${route.code}`).toBe(true);
                  }
                }
              }
            }
           }
          }
        }
      }
    }
    // every halt is reached, so the invariant is not vacuously true
    expect([...halts].sort()).toEqual(['AWAITING_HUMAN_PLAN_SIGNOFF', 'AWAITING_HUMAN_VERIFIER_DECISION', 'ESCALATE_TO_HUMAN', 'KNOWLEDGE_INPUT_INVALID']);
  });

  for (const scale of CHANGE_SCALES) {
    it(`verified × ${scale} routes to knowledge-update when every knowledge-sync reason is KNOWLEDGE_UNSYNCED`, () => {
      const route = routeChange(facts({ status: 'verified', scale, knowledgeSyncReasons: [UNSYNCED] }));
      expect(route.next).toBe('knowledge-update');
      expect(route.reasons.join(' ')).toContain('prospec-knowledge-update is the next station');
    });
  }

  // Both light scales skip plan, for different reasons: quick still has a tasks
  // station, backfill has none at all and owes a finished promotion instead.
  it('routes each scale at story per its artifact contract', () => {
    const expected: Record<string, string> = {
      quick: 'tasks',
      backfill: 'promote',
      standard: 'plan',
      full: 'plan',
    };
    for (const scale of CHANGE_SCALES) {
      expect(routeChange(facts({ status: 'story', scale })).next).toBe(expected[scale]);
    }
  });
});

/**
 * The issue registration is display data, not a routing fact (issue #131): the
 * router carries it so `prospec status` can print it, and every station verdict
 * must be computed as if it were not there.
 */
describe('status-router — issue registration pass-through', () => {
  it('carries the registered issue reference into the route unchanged', () => {
    expect(routeChange(facts({ issue: '#131' })).issue).toBe('#131');
  });

  it('omits the key entirely when the facts carry no issue', () => {
    const route = routeChange(facts());
    expect(route.issue).toBeUndefined();
    // Absent, not present-and-undefined: the display layer distinguishes the
    // two, and a spread writing `issue: undefined` would collapse them.
    expect(Object.hasOwn(route, 'issue')).toBe(false);
  });

  it('leaves every routing verdict identical across the whole status × scale matrix', () => {
    for (const status of CHANGE_STATUSES) {
      for (const scale of CHANGE_SCALES) {
        const without = routeChange(facts({ status, scale }));
        const { issue, ...withIssue } = routeChange(facts({ status, scale, issue: '#131' }));
        expect(issue).toBe('#131');
        expect(withIssue).toEqual(without);
      }
    }
  });
});

describe('resolveNextSkillPath — actionable skill target (REQ-LIB-059)', () => {
  it('composes {skillPath}/{station skill dir}/SKILL.md for the first configured agent', () => {
    expect(resolveNextSkillPath(['claude'], 'verify')).toBe(
      '.claude/skills/prospec-verify/SKILL.md',
    );
  });

  it('maps the station to its skill directory name, not prospec-{station} (story → prospec-new-story)', () => {
    expect(resolveNextSkillPath(['claude'], 'story')).toBe(
      '.claude/skills/prospec-new-story/SKILL.md',
    );
  });

  it('uses the first agent as canonical and its registry skillPath (codex → .agents/skills)', () => {
    expect(resolveNextSkillPath(['codex', 'claude'], 'tasks')).toBe(
      '.agents/skills/prospec-tasks/SKILL.md',
    );
  });

  it('returns null when no agent is configured', () => {
    expect(resolveNextSkillPath([], 'verify')).toBeNull();
  });

  it('returns null at a terminal change (station is null)', () => {
    expect(resolveNextSkillPath(['claude'], null)).toBeNull();
  });

  it('returns null for an unknown agent name (never a hardcoded directory)', () => {
    expect(resolveNextSkillPath(['bogus-agent'], 'verify')).toBeNull();
  });
});


describe('resolveNextSkill — canonical station identity (REQ-LIB-059)', () => {
  it('names the canonical skill for every station, without a host sigil', () => {
    for (const station of SDD_STATIONS) {
      const identity = resolveNextSkill(station);
      expect(identity, station).toBe(STATION_SKILLS[station]);
      expect(identity, `${station} identity must carry no host sigil`).toMatch(/^prospec-[a-z-]+$/);
    }
  });

  it('maps the station to its skill name, not prospec-{station} (story → prospec-new-story)', () => {
    expect(resolveNextSkill('story')).toBe('prospec-new-story');
    expect(resolveNextSkill('promote')).toBe('prospec-promote-backfill');
  });

  it('returns null at a terminal change (station is null)', () => {
    expect(resolveNextSkill(null)).toBeNull();
  });

  it('is independent of configured agents — identity survives where the path resolver gives up', () => {
    // The identity is what a host invokes; it exists whether or not this project
    // configures an agent whose deployment root a file path could be built from.
    expect(resolveNextSkill('verify')).toBe('prospec-verify');
    expect(resolveNextSkillPath([], 'verify')).toBeNull();
    expect(resolveNextSkillPath(['bogus-agent'], 'verify')).toBeNull();
  });

  it('performs no I/O and decides no route — the same facts route identically either way', () => {
    for (const status of CHANGE_STATUSES) {
      for (const scale of CHANGE_SCALES) {
        const before = routeChange(facts({ status, scale }));
        const identity = resolveNextSkill(before.next);
        const after = routeChange(facts({ status, scale }));
        expect(after).toEqual(before);
        expect(identity).toBe(before.next === null ? null : ROUTE_TARGET_SKILLS[before.next]);
      }
    }
  });
});

describe('shared escalation routing', () => {
  const event = { event_id: 'e2', station: 'prospec-plan' as const, trigger: 'station_retry_limit_exceeded' as const, ordinal: 2, legacy: false };
  const history = { events: [{ ...event, event_id: 'e1', ordinal: 1 }, event], pending: event, grants: [], completeness: 'complete' as const };
  it('routes pending repeat history to the same CLI decision', () => {
    const result = routeChange(facts({ status: 'plan', escalationHistory: history, premise: { state: 'blocked', findings: [], remedy: '', limitation: '' } }));
    expect(result.code).toBe('ESCALATE_TO_HUMAN');
    expect(result.escalation?.recommended).toBe('re-scope');
    expect(result.escalation?.ordinal).toBe(2);
    expect(result.escalation?.handling_rules[0]).toBe(ESCALATION_STOP_RULE);
  });
  it('routes a scoped grant back to its station without forging a PASS', () => {
    const result = routeChange(facts({ status: 'plan', lastPlanVerifierResult: 'FAIL', planFlawsStreak: 4,
      escalationHistory: { ...history, grants: [{ event_id: 'e2', station: event.station, grant_id: 'g1', reason: 'repair', consumed_by: null }] },
    }));
    expect(result.next).toBe('plan');
    expect(result.code).not.toBe('ESCALATE_TO_HUMAN');
    expect(result.escalation?.recommended).toBe('re-scope');
    // The route authorizes an attempt, so its decision must not also say stop.
    expect(result.blockingGates.join(' ')).toContain('One new accepted attempt is authorized');
    expect(result.escalation?.handling_rules).toContain(ESCALATION_GRANTED_RULE);
    expect(result.escalation?.handling_rules).not.toContain(ESCALATION_STOP_RULE);
  });
  it('does not block a resolved event from lifetime history alone', () => {
    const result = routeChange(facts({ status: 'plan', lastPlanVerifierResult: 'PASS', escalationHistory: { ...history, pending: null } }));
    expect(result.next).toBe('tasks');
    expect(result.escalationHistory?.events).toHaveLength(2);
  });
});

describe('premise route target', () => {
  const blocked = { state: 'blocked' as const, findings: ['verification pending'], remedy: 'Investigate then update proposal', limitation: 'Structural only' };
  it.each(['story', 'plan', 'tasks', 'implemented', 'verified'] as const)('returns %s to exploration without regressing current', (status) => {
    const before = facts({ status });
    const route = routeChange({ ...before, premise: blocked });
    expect(route).toMatchObject({ status, next: 'explore', code: 'PREMISE_INCOMPLETE' });
    expect(route.current).toBe(routeChange(before).current);
    expect(routeChange({ ...before, premise: { ...blocked, state: 'ready' } }).next).toBe(routeChange(before).next);
  });
  it('keeps archived terminal', () => {
    expect(routeChange(facts({ status: 'archived', premise: blocked })).next).toBeNull();
  });
  it('resolves exploration skill and host path', () => {
    expect(resolveNextSkill('explore')).toBe('prospec-explore');
    expect(resolveNextSkillPath(['codex'], 'explore')).toContain('prospec-explore/SKILL.md');
  });
});
