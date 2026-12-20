import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { vol } from 'memfs';
import { execute, verifyBelowBarStreak, planningFlawsStreak } from '../../../src/services/status.service.js';
import { collectGitTimestamps } from '../../../src/lib/drift-sources.js';
import type { ChangeRouteFacts } from '../../../src/types/status.js';
import { planVersionDigest } from '../../../src/lib/escalation.js';
import { premiseProposal, verifiedPremise } from '../../helpers/premise.js';

vi.mock('node:fs', async () => {
  const memfs = await import('memfs');
  return { ...memfs.fs, default: memfs.fs };
});
vi.mock('node:child_process', async (importOriginal) =>
  (await import('../../helpers/no-child-process.js')).withoutSpawns(await importOriginal<typeof import('node:child_process')>()));

/**
 * The facts this service hands the router, captured per call.
 *
 * Asserting on the returned `ChangeRoute` cannot see what the service produced:
 * `routeChange` spreads `issue` conditionally itself, so it absorbs a service
 * that writes the key unconditionally (with `issue: undefined`) and the route
 * comes out identical either way. Delegating to the real router keeps every
 * other test in this file black-box.
 */
const { routedFacts } = vi.hoisted(() => ({ routedFacts: [] as ChangeRouteFacts[] }));

vi.mock('../../../src/lib/status-router.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/lib/status-router.js')>();
  return {
    ...actual,
    routeChange: (facts: ChangeRouteFacts) => {
      routedFacts.push(facts);
      return actual.routeChange(facts);
    },
  };
});

vi.mock('../../../src/lib/drift-sources.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/lib/drift-sources.js')>();
  return {
    ...actual,
    collectGitTimestamps: vi.fn((...args: Parameters<typeof actual.collectGitTimestamps>) =>
      actual.collectGitTimestamps(...args),
    ),
  };
});

beforeEach(() => {
  vol.reset();
  vi.clearAllMocks();
  routedFacts.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const CWD = '/project';

function metadataYaml(fields: { name: string; status: string; scale?: string; extra?: string }): string {
  return (
    `name: ${fields.name}\n` +
    `created_at: 2026-01-01T00:00:00.000Z\n` +
    `status: ${fields.status}\n` +
    (fields.scale === undefined ? '' : `scale: ${fields.scale}\n`) +
    (fields.extra?.includes('related_modules:') ? '' : 'related_modules: []\n') +
    (fields.extra ?? '')
  );
}

function passed(status: string): string {
  if (status !== 'plan' && status !== 'tasks') return '';
  return `quality_log:
  - skill: prospec-${status}
    date: 2026-01-02
    result: PASS
    verifier_verdict: PASS
    warnings: []
`;
}

it('labels unsupported records without echoing their fields or inferring freshness from status', async () => {
  const file = `${CWD}/.prospec/changes/mixed/metadata.yaml`;
  vol.fromJSON({
    [`${CWD}/.prospec.yaml`]: 'project: { name: test }\ntest_evidence: { scope: change, base: refs/heads/main }\n',
    [file]: metadataYaml({ name: 'mixed', status: 'implemented', extra: [
      'review_provenance: { digest: stale, date: old, scope: future, fingerprint_version: unknown }',
      'test_provenance: { digest: old, date: old, scope: repository-inputs-without-knowledge-v1, fingerprint_version: test-inputs-v1, command: test, exit_code: 0, test_policy: { version: 1, excluded_path: docs/ai-knowledge } }',
    ].join('\n') }),
  });
  const before = vol.readFileSync(file, 'utf8');
  const report = await execute({ cwd: CWD });
  expect(report.changes[0]?.evidenceScope).toEqual({
    configured: 'change', review: 'unsupported', test: 'repository-inputs-without-knowledge-v1',
  });
  expect(vol.readFileSync(file, 'utf8')).toBe(before);
});

it('counts verified changes and measures UTC days from the latest graduating grade', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2026-03-02T23:59:00Z'));
    const entry = (date: string, grade = 'S') =>
      `  - { skill: prospec-verify, date: "${date}", result: PASS, warnings: [], grade: ${grade} }\n`;
    const rows = {
      a: entry('2026-01-01') + entry('2026-02-28', 'A') + entry('2026-03-01', 'B'),
      b: entry('2026-02-31'), c: entry('2026-03-03'), d: '', e: entry('2026-03-02'), f: '',
    };
    vol.fromJSON(Object.fromEntries(Object.entries(rows).map(([name, log]) => [
      `${CWD}/.prospec/changes/${name}/metadata.yaml`,
      metadataYaml({ name, status: name === 'f' ? 'story' : 'verified', extra: log && 'quality_log:\n' + log }),
    ])));
    const report = await execute({ cwd: CWD });
    expect(report.errors).toEqual([]);
    expect(report.verifiedCount).toBe(5);
    expect(report.changes.map(change => change.archiveWaitDays)).toStrictEqual([2, null, null, null, 0, undefined]);
  } finally {
    vi.useRealTimers();
  }
});

describe('status.service — clean states', () => {
  it('reports clean when .prospec/changes/ does not exist', async () => {
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\n' });
    const report = await execute({ cwd: CWD });
    expect(report.clean).toBe(true);
    expect(report.changes).toEqual([]);
    expect(report.errors).toEqual([]);
  });

  it('reports clean when the changes directory is empty', async () => {
    vol.fromJSON({ [`${CWD}/.prospec/changes/.gitkeep`]: '' });
    const report = await execute({ cwd: CWD });
    expect(report.clean).toBe(true);
  });

  it('excludes archived changes — archived-only is clean', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/old-change/metadata.yaml`]: metadataYaml({
        name: 'old-change',
        status: 'archived',
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.clean).toBe(true);
    expect(report.changes).toEqual([]);
  });
});

describe('status.service — verifier confirmations', () => {
  const config = `${CWD}/.prospec.yaml`;
  const project = 'project: { name: test }\n';
  const change = (name: string) => `${CWD}/.prospec/changes/${name}/metadata.yaml`;
  const extra = 'quality_log:\n' + ['plan', 'tasks'].flatMap(status =>
    ['full', 'confirmation'].map(kind => {
      const id = `${status}-${kind}`;
      return `  - skill: prospec-${status}
    date: "2026-12-19"
    result: WARN
    verifier_verdict: WARN
    verifier_kind: ${kind}
    attempt_id: ${id}
    accepted: { request_id: ${id} }
    mandatory: [repair ${id}]
    warnings: []`;
    }),
  ).join('\n');

  it.each([undefined, 2, 0])('uses only the active planning station with limit %s', async value => {
    vol.fromJSON({
      [config]: project + (value === undefined ? '' : `workflow: { max_verifier_confirmations: ${value} }\n`),
      [change('a')]: metadataYaml({ name: 'a', status: 'plan', extra }),
      [change('b')]: metadataYaml({ name: 'b', status: 'tasks', scale: 'quick', extra }),
      [change('c')]: metadataYaml({ name: 'c', status: 'verified', extra }),
      [change('d')]: metadataYaml({ name: 'd', status: 'plan', scale: 'quick', extra }),
    });
    const before = vol.toJSON();
    const report = await execute({ cwd: CWD });
    expect(report.errors).toEqual([]);
    expect(vol.toJSON()).toEqual(before);
    if (value === 0) expect(report.diagnostic).toContain('workflow.max_verifier_confirmations');
    else expect(report.diagnostic).toBeUndefined();
    const halted = value !== 2;
    for (const [i, status] of ['plan', 'tasks'].entries()) {
      const attemptId = `${status}-confirmation`;
      const confirmation = { attemptId, mandatory: [`repair ${attemptId}`], limit: value || 1, count: 1, halted };
      expect(routedFacts[i]?.confirmation).toEqual(confirmation);
      expect(report.changes[i]).toMatchObject({
        confirmation, next: halted ? null : status,
        code: halted ? 'AWAITING_HUMAN_VERIFIER_DECISION' : `${status.toUpperCase()}_VERIFIER_PENDING`,
      });
      if (halted) {
        expect(report.changes[i]).not.toHaveProperty('nextSkill');
        expect(report.changes[i]?.blockingGates.join(' ')).toContain('--resolve-attempt');
      }
    }
    expect(routedFacts.slice(2).map(f => f.confirmation)).toEqual([undefined, undefined]);
  });

  it('diagnoses an invalid setting even with no active changes', async () => {
    vol.fromJSON({ [config]: project + 'workflow: { max_verifier_confirmations: bad }\n' });
    const report = await execute({ cwd: CWD });
    expect(report.clean).toBe(true);
    expect(report.diagnostic).toContain('workflow.max_verifier_confirmations');
  });
});

describe('status.service — routing in-flight changes', () => {
  it('routes a standard change at plan to tasks', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'plan',
        extra: passed('plan'),
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.clean).toBe(false);
    expect(report.changes).toHaveLength(1);
    expect(report.changes[0]).toMatchObject({
      name: 'add-auth',
      status: 'plan',
      scale: 'standard', // absent scale resolves to standard
      current: 'plan',
      next: 'tasks',
    });
  });

  it('routes multiple in-flight changes, sorted by name', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/b-change/metadata.yaml`]: metadataYaml({
        name: 'b-change',
        status: 'story',
        scale: 'quick',
      }),
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes.map((c) => c.name)).toEqual(['a-change', 'b-change']);
    expect(report.changes[0]?.next).toBe('archive');
    expect(report.changes[1]?.next).toBe('tasks'); // quick legal skip
  });

  it('counts only code tasks for the implement gate ([M]/[V] excluded)', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'tasks',
        extra: passed('tasks'),
      }),
      [`${CWD}/.prospec/changes/add-auth/tasks.md`]: [
        '- [x] T1 code task done',
        '- [ ] T2 code task pending',
        '- [ ] T3 [M] manual task never counted',
        '- [x] T4 [V] verification task never counted',
        'not a task line',
      ].join('\n'),
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.blockingGates.join(' ')).toContain('1/2');
  });

  // The router's gate is only as good as the task grammar it is fed: under CRLF
  // every checkbox line used to miss, so a half-done task list routed as if it
  // held no code tasks at all.
  it('counts the same code tasks whether tasks.md is LF or CRLF', async () => {
    const TASKS = [
      '- [x] T1 code task done',
      '- [ ] T2 code task pending',
      '- [ ] T3 [M] manual task never counted',
      '- [x] T4 [V] verification task never counted',
    ].join('\n');

    const factsFor = async (tasks: string): Promise<ChangeRouteFacts> => {
      vol.reset();
      routedFacts.length = 0;
      vol.fromJSON({
        [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
          name: 'add-auth',
          status: 'tasks',
        }),
        [`${CWD}/.prospec/changes/add-auth/tasks.md`]: tasks,
      });
      await execute({ cwd: CWD });
      return routedFacts[0]!;
    };

    const lf = await factsFor(TASKS);
    const crlf = await factsFor(TASKS.replace(/\n/g, '\r\n'));
    expect(crlf).toEqual(lf);
    // Anti-vacuity: an empty count would make the two sides agree on nothing.
    expect(lf).toMatchObject({ codeTasksTotal: 2, codeTasksDone: 1 });
  });

  it.each([
    ['a Design Source', '# Proposal\n\n## Design Source\n\nhttps://design.example/frame/1\n'],
    ['a legacy UI Scope', '# Proposal\n\n## UI Scope\n\n**Scope:** full\n'],
  ])('routes plan → tasks when proposal.md declares %s', async (_label, proposal) => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/add-ui/metadata.yaml`]: metadataYaml({
        name: 'add-ui',
        status: 'plan',
        extra: passed('plan'),
      }),
      [`${CWD}/.prospec/changes/add-ui/proposal.md`]: proposal,
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('tasks');
    expect(report.changes[0]?.code).toBe('LIFECYCLE_NEXT');
  });

  it('routes implemented → verify when review_provenance exists, with the last verify grade', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'implemented',
        extra:
          'review_provenance:\n  digest: abc123\n  date: 2026-01-02\n' +
          'quality_log:\n' +
          '  - skill: prospec-verify\n    date: 2026-01-02\n    result: WARN\n    warnings: []\n    grade: B\n',
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('verify');
    expect(report.changes[0]?.reasons.join(' ')).toContain('grade B did not advance');
  });

  it('routes a backfill change at implemented as a legal entry', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/doc-legacy/metadata.yaml`]: metadataYaml({
        name: 'doc-legacy',
        status: 'implemented',
        scale: 'backfill',
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('review');
    expect(report.changes[0]?.reasons.join(' ')).toContain('legal lifecycle entry');
  });

  // #411: Knowledge sync is checked before review, so an undeclared scope halts
  // an unreviewed change here instead of only at `verified`.
  it('halts an unreviewed implemented change whose related_modules scope is undeclared', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/doc-legacy/metadata.yaml`]:
        'name: doc-legacy\ncreated_at: 2026-01-01T00:00:00.000Z\nstatus: implemented\nscale: backfill\n',
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBeNull();
    expect(report.changes[0]?.code).toBe('KNOWLEDGE_INPUT_INVALID');
  });
});

describe('status.service — unresolved warnings (issue #228)', () => {
  it('surfaces each warning of a skill whose latest quality_log entry is WARN', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'tasks',
        extra:
          'quality_log:\n' +
          '  - skill: prospec-plan\n    date: 2026-01-02\n    result: WARN\n' +
          '    warnings:\n      - sizing note\n      - dep risk\n',
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(routedFacts[0]?.unresolvedWarnings).toEqual([
      { skill: 'prospec-plan', warning: 'sizing note', date: '2026-01-02' },
      { skill: 'prospec-plan', warning: 'dep risk', date: '2026-01-02' },
    ]);
    expect(report.changes[0]?.unresolvedWarnings).toHaveLength(2);
  });

  it('drops a WARN once the same skill later records a non-WARN result', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'tasks',
        extra:
          'quality_log:\n' +
          '  - skill: prospec-plan\n    date: 2026-01-02\n    result: WARN\n' +
          '    warnings:\n      - sizing note\n' +
          '  - skill: prospec-plan\n    date: 2026-01-03\n    result: PASS\n    warnings: []\n',
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(routedFacts[0]?.unresolvedWarnings).toEqual([]);
    // empty is stripped by the router (like `issue`), so the route omits the key
    expect(report.changes[0]?.unresolvedWarnings).toBeUndefined();
  });

  it('surfaces WARNs per skill independently', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'implemented',
        extra:
          'review_provenance:\n  digest: abc\n  date: 2026-01-02\n' +
          'quality_log:\n' +
          '  - skill: prospec-tasks\n    date: 2026-01-02\n    result: PASS\n    warnings: []\n' +
          '  - skill: prospec-review\n    date: 2026-01-03\n    result: WARN\n' +
          '    warnings:\n      - major left\n',
      }),
    });
    await execute({ cwd: CWD });
    expect(routedFacts[0]?.unresolvedWarnings).toEqual([
      { skill: 'prospec-review', warning: 'major left', date: '2026-01-03' },
    ]);
  });

  it('is empty when there is no quality_log', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'tasks',
      }),
    });
    await execute({ cwd: CWD });
    expect(routedFacts[0]?.unresolvedWarnings).toEqual([]);
  });
});

describe('status.service — malformed records are reported, never fatal', () => {
  it('names a change whose metadata fails the schema and still routes the rest', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/bad-change/metadata.yaml`]: metadataYaml({
        name: 'bad-change',
        status: 'not-a-status',
      }),
      [`${CWD}/.prospec/changes/good-change/metadata.yaml`]: metadataYaml({
        name: 'good-change',
        status: 'story',
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.clean).toBe(false);
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]?.name).toBe('bad-change');
    expect(report.errors[0]?.error).toContain('status');
    expect(report.changes.map((c) => c.name)).toEqual(['good-change']);
  });

  it('reports a change directory without metadata.yaml', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/no-metadata/proposal.md`]: '# Proposal\n',
    });
    const report = await execute({ cwd: CWD });
    expect(report.errors).toEqual([
      { name: 'no-metadata', error: 'metadata.yaml missing' },
    ]);
  });

  it('reports unparseable YAML as an error entry', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/bad-yaml/metadata.yaml`]: 'name: [unclosed\n  status:::\n',
    });
    const report = await execute({ cwd: CWD });
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]?.name).toBe('bad-yaml');
  });
});

describe('status.service — read-only purity', () => {
  it('leaves the filesystem byte-identical', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'tasks',
      }),
      [`${CWD}/.prospec/changes/add-auth/tasks.md`]: '- [ ] T1 pending\n',
    });
    const before = vol.toJSON();
    await execute({ cwd: CWD });
    expect(vol.toJSON()).toEqual(before);
  });
});

describe('status.service — issue registration (issue #131)', () => {
  const changeWith = (extra?: string) => ({
    [`${CWD}/.prospec/changes/add-widget/metadata.yaml`]: metadataYaml({
      name: 'add-widget',
      status: 'plan',
      ...(extra === undefined ? {} : { extra }),
    }),
  });

  it('carries a registered issue reference into the facts and out to the route', async () => {
    vol.fromJSON(changeWith('issue: "#131"\n'));
    const report = await execute({ cwd: CWD });
    expect(routedFacts).toHaveLength(1);
    expect(routedFacts[0]?.issue).toBe('#131');
    expect(report.changes[0]?.issue).toBe('#131');
  });

  // Asserted on the FACTS, not the route: the router drops an `issue:
  // undefined` of its own accord, so a route-level assertion passes even when
  // this service writes the key unconditionally (mutation-verified — replacing
  // the conditional spread in collectFacts with `issue: metadata.issue` turns
  // this test red, and left the route-level version green).
  it('omits the key from the facts for a change that registered none', async () => {
    vol.fromJSON(changeWith());
    const report = await execute({ cwd: CWD });
    expect(routedFacts).toHaveLength(1);
    expect(Object.hasOwn(routedFacts[0] as object, 'issue')).toBe(false);
    expect(Object.hasOwn(report.changes[0] as object, 'issue')).toBe(false);
  });

  // A blank registration is not a registration: the schema is `z.string()`
  // with no floor, so `issue: ""` parses, and every reader must agree it means
  // unregistered (the archive summary already does).
  it.each(['issue: ""\n', "issue: '   '\n"])(
    'treats a blank registration (%j) as absent',
    async (extra) => {
      vol.fromJSON(changeWith(extra));
      await execute({ cwd: CWD });
      expect(routedFacts).toHaveLength(1);
      expect(Object.hasOwn(routedFacts[0] as object, 'issue')).toBe(false);
    },
  );
});

describe('status.service — knowledge-aware routing at verified', () => {
  it('routes verified to archive with declared empty scope and no delta-spec', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('archive');
    expect(routedFacts[0]?.knowledgeSyncReasons).toEqual([]);
  });

  it.each(['standard', 'quick'])('halts legacy unspecified scope at verified for %s and leaves metadata unchanged', async (scale) => {
    const metadata = metadataYaml({ name: 'legacy', status: 'verified', scale }).replace('related_modules: []\n', '');
    const metadataPath = `${CWD}/.prospec/changes/legacy/metadata.yaml`;
    vol.fromJSON({ [metadataPath]: metadata });
    const report = await execute({ cwd: CWD });
    expect(report.errors).toEqual([]);
    expect(report.changes[0]).toMatchObject({ next: null, code: 'KNOWLEDGE_INPUT_INVALID' });
    const reasons = routedFacts[0]!.knowledgeSyncReasons;
    expect(reasons.map((reason) => reason.code)).toEqual(['KNOWLEDGE_INPUT_INVALID']);
    expect(reasons[0]!.message).toContain('scope is unspecified');
    expect(reasons[0]!.remediation).toContain('prospec change related-modules <module...> --change legacy');
    expect(reasons[0]!.remediation).toContain('prospec change related-modules --no-related-modules --change legacy');
    expect(vol.readFileSync(metadataPath, 'utf8')).toBe(metadata);
  });

  // #310 R1-5: knowledge-update cannot register a mistyped related_modules name,
  // so the route halts and names the correction command instead of looping there.
  it('halts with KNOWLEDGE_INPUT_INVALID for related-only unregistered input', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
        extra: 'related_modules:\n  - missing-module\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: types\n    paths: [src/types]\n    keywords: [types]\n',
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBeNull();
    expect(report.changes[0]?.code).toBe('KNOWLEDGE_INPUT_INVALID');
    expect(routedFacts[0]?.knowledgeSyncReasons.map((r) => r.code)).toEqual(['KNOWLEDGE_INPUT_INVALID']);
    const reasons = report.changes[0]!.reasons.join(' ');
    expect(reasons).toContain('missing-module');
    expect(reasons).toContain('prospec change related-modules <module...> --change a-change');
  });

  it('halts with KNOWLEDGE_INPUT_INVALID on a non-canonical REQ id, naming the id and the rename', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({ name: 'a-change', status: 'verified' }),
      [`${CWD}/.prospec/changes/a-change/delta-spec.md`]: '## MODIFIED\n\n### REQ-TYPES-01: x\n',
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: types\n    paths: [src/types]\n    keywords: [types]\n',
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBeNull();
    expect(report.changes[0]?.code).toBe('KNOWLEDGE_INPUT_INVALID');
    const reasons = report.changes[0]!.reasons.join(' ');
    expect(reasons).toContain('REQ-TYPES-01');
    expect(reasons).toContain('REQ-{MODULE}-NNN');
  });

  it('halts with KNOWLEDGE_INPUT_INVALID on an unparseable module-map.yaml, naming the map', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
        extra: 'related_modules:\n  - types\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]: 'modules: [\n  - : :\n',
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBeNull();
    expect(report.changes[0]?.code).toBe('KNOWLEDGE_INPUT_INVALID');
    expect(report.changes[0]!.reasons.join(' ')).toContain('repair module-map.yaml');
  });

  it('computes knowledge-sync reasons at implemented and verified, and at no earlier status', async () => {
    // A module map the typo is absent from, so the change carries a reason wherever
    // it is computed — an empty list below is the status gate, not the fixture.
    const files = (status: string) => ({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status,
        extra: 'related_modules:\n  - missing-module\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: types\n    paths: [src/types]\n    keywords: [types]\n',
    });
    for (const status of ['implemented', 'verified']) {
      vol.reset();
      routedFacts.length = 0;
      vol.fromJSON(files(status));
      await execute({ cwd: CWD });
      expect(routedFacts[0]?.knowledgeSyncReasons.length, status).toBeGreaterThan(0);
    }
    for (const status of ['story', 'plan', 'tasks']) {
      vol.reset();
      routedFacts.length = 0;
      vol.fromJSON(files(status));
      await execute({ cwd: CWD });
      expect(routedFacts[0]?.knowledgeSyncReasons, status).toEqual([]);
    }
  });

  // #411 R1-3: once reviewed, an implemented change routes by review/verify facts
  // alone, so its knowledge-sync gaps are not computed — an unreadable map cannot
  // turn its VERIFY_PENDING route into an error entry.
  it('does not compute knowledge-sync reasons for an implemented change that already has review provenance', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'implemented',
        extra: 'related_modules:\n  - types\nreview_provenance:\n  digest: abc123\n  date: 2026-01-02\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]: 'modules: [\n  - : :\n',
    });
    const report = await execute({ cwd: CWD });
    expect(routedFacts[0]?.knowledgeSyncReasons).toEqual([]);
    expect(report.changes[0]?.next).toBe('verify');
    expect(report.changes[0]?.code).toBe('VERIFY_PENDING');
  });

  it('routes verified to knowledge-update when affected module lacks last_verified', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
        extra: 'related_modules:\n  - types\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: types\n    paths: [src/types]\n    keywords: [types]\n',
      [`${CWD}/prospec/ai-knowledge/modules/types/README.md`]: '# Types\n',
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('knowledge-update');
    expect(routedFacts[0]?.knowledgeSyncReasons.map((r) => r.code)).toEqual(['KNOWLEDGE_UNSYNCED']);
  });

  it('routes verified to knowledge-update when affected module README is missing', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
        extra: 'related_modules:\n  - types\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: types\n    paths: [src/types]\n    keywords: [types]\n    last_verified: "2026-01-01T00:00:00Z"\n',
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('knowledge-update');
    expect(routedFacts[0]?.knowledgeSyncReasons.map((r) => r.code)).toEqual(['KNOWLEDGE_UNSYNCED']);
  });

  it('reports only the affected modules while digesting against the whole map (REQ-LIB-070)', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
        extra: 'related_modules:\n  - types\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n' +
        '  - name: types\n    paths: [src/types]\n    keywords: [types]\n    last_verified: "2026-01-01T00:00:00Z"\n' +
        '  - name: lib\n    paths: [src/lib]\n    keywords: [lib]\n    last_verified: "2026-01-01T00:00:00Z"\n',
      [`${CWD}/prospec/ai-knowledge/modules/types/README.md`]: '# Types\n',
      [`${CWD}/prospec/ai-knowledge/modules/lib/README.md`]: '# Lib\n',
    });
    await execute({ cwd: CWD });
    const mock = vi.mocked(collectGitTimestamps);
    expect(mock).toHaveBeenCalled();
    // The digests are taken against the whole map so a failure attributes alike, while
    // only the affected module is reported — the sibling `lib` is never walked for times.
    expect(mock.mock.calls[0]?.[1].modules.map((m) => m.name)).toEqual(['types', 'lib']);
    expect([...(mock.mock.calls[0]?.[5]?.subset ?? [])]).toEqual(['types']);
  });

  it('routes verified to archive when all affected modules are verified with README', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
        extra: 'related_modules:\n  - types\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: types\n    paths: [src/types]\n    keywords: [types]\n    last_verified: "2026-01-01T00:00:00Z"\n',
      [`${CWD}/prospec/ai-knowledge/modules/types/README.md`]: '# Types\n',
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('archive');
    expect(routedFacts[0]?.knowledgeSyncReasons).toEqual([]);
  });

  it('derives affected modules from delta-spec.md with declared empty scope', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
      }),
      [`${CWD}/.prospec/changes/a-change/delta-spec.md`]: [
        '# Delta Spec',
        '## ADDED',
        '### REQ-TYPES-099: New Type Requirement',
        '**Feature:** types',
        '**Story:** US-1',
        '**Spec:** New type contract.',
      ].join('\n'),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: types\n    paths: [src/types]\n    keywords: [types]\n    last_verified: "2026-01-01T00:00:00Z"\n',
      [`${CWD}/prospec/ai-knowledge/modules/types/README.md`]: '# Types\n',
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('archive');
    expect(routedFacts[0]?.knowledgeSyncReasons).toEqual([]);
  });

  it('routes verified to knowledge-update when the source digest indicates stale module knowledge', async () => {
    const { collectGitTimestamps } = await import('../../../src/lib/drift-sources.js');
    vi.mocked(collectGitTimestamps).mockReturnValueOnce({
      available: true,
      modules: [
        {
          name: 'types',
          readme_path: 'prospec/ai-knowledge/modules/types/README.md',
          readme_exists: true,
          last_src_commit: '2026-01-05T00:00:00Z',
          last_readme_commit: '2026-01-01T00:00:00Z',
          last_sub_module_commit: null,
          last_verified: '2026-01-01T00:00:00Z',
          source: { recorded: `source-v1:${'a'.repeat(64)}`, current: `source-v1:${'b'.repeat(64)}` },
        },
      ],
    });

    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
        extra: 'related_modules:\n  - types\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: types\n    paths: [src/types]\n    keywords: [types]\n    last_verified: "2026-01-01T00:00:00Z"\n',
      [`${CWD}/prospec/ai-knowledge/modules/types/README.md`]: '# Types\n',
    });

    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('knowledge-update');
    expect(routedFacts[0]?.knowledgeSyncReasons.map((r) => r.code)).toEqual(['KNOWLEDGE_UNSYNCED']);
  });

  it('routes to knowledge-update when a delta-spec module is stale though related_modules is fresh (union)', async () => {
    const { collectGitTimestamps } = await import('../../../src/lib/drift-sources.js');
    const ts = (name: string, current: string) => ({
      name,
      readme_path: `prospec/ai-knowledge/modules/${name}/README.md`,
      readme_exists: true,
      last_src_commit: '2026-01-01T00:00:00Z',
      last_readme_commit: '2026-01-01T00:00:00Z',
      last_sub_module_commit: null,
      last_verified: '2026-01-01T00:00:00Z',
      source: { recorded: `source-v1:${'a'.repeat(64)}`, current: `source-v1:${current.repeat(64)}` },
    });
    vi.mocked(collectGitTimestamps).mockReturnValueOnce({
      available: true,
      modules: [ts('lib', 'a'), ts('services', 'b')],
    });
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
        extra: 'related_modules:\n  - lib\n',
      }),
      [`${CWD}/.prospec/changes/a-change/delta-spec.md`]: '## ADDED\n\n### REQ-SERVICES-001: x\n',
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: lib\n    paths: [src/lib]\n    keywords: [lib]\n    last_verified: "2026-01-01T00:00:00Z"\n' +
        '  - name: services\n    paths: [src/services]\n    keywords: [services]\n    last_verified: "2026-01-01T00:00:00Z"\n',
      [`${CWD}/prospec/ai-knowledge/modules/lib/README.md`]: '# lib\n',
      [`${CWD}/prospec/ai-knowledge/modules/services/README.md`]: '# services\n',
    });

    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('knowledge-update');
    expect(routedFacts[0]?.knowledgeSyncReasons.map((r) => r.code)).toEqual(['KNOWLEDGE_UNSYNCED']);
  });

  it('resolves a proven backfill feature slug through its Feature header, so the change routes to archive', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/bf/metadata.yaml`]: metadataYaml({
        name: 'bf',
        status: 'verified',
        scale: 'backfill',
        extra: 'related_modules:\n  - lib\n',
      }),
      [`${CWD}/.prospec/changes/bf/backfill-draft.md`]: '# draft\n',
      [`${CWD}/.prospec/changes/bf/delta-spec.md`]: '## ADDED\n\n### REQ-USER-PROFILE-001: profile\n\n**Feature:** user-profile\n',
      [`${CWD}/prospec/ai-knowledge/feature-map.yaml`]:
        'features:\n  - feature: user-profile\n    modules: [lib]\n    req_prefixes: []\n    status: active\n',
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: lib\n    paths: [src/lib]\n    keywords: [lib]\n    last_verified: "2026-01-01T00:00:00Z"\n',
      [`${CWD}/prospec/ai-knowledge/modules/lib/README.md`]: '# lib\n',
    });

    await execute({ cwd: CWD });
    // without `scale` the slug would read as a new, unregistered module
    expect(routedFacts[0]?.knowledgeSyncReasons).toEqual([]);
  });

  it('routes verified to archive when the source digest confirms module knowledge is fresh', async () => {
    const { collectGitTimestamps } = await import('../../../src/lib/drift-sources.js');
    vi.mocked(collectGitTimestamps).mockReturnValueOnce({
      available: true,
      modules: [
        {
          name: 'types',
          readme_path: 'prospec/ai-knowledge/modules/types/README.md',
          readme_exists: true,
          last_src_commit: '2026-01-01T00:00:00Z',
          last_readme_commit: '2026-01-01T00:00:00Z',
          last_sub_module_commit: null,
          last_verified: '2026-01-01T00:00:00Z',
          source: { recorded: `source-v1:${'a'.repeat(64)}`, current: `source-v1:${'a'.repeat(64)}` },
        },
      ],
    });

    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
        extra: 'related_modules:\n  - types\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: types\n    paths: [src/types]\n    keywords: [types]\n    last_verified: "2026-01-01T00:00:00Z"\n',
      [`${CWD}/prospec/ai-knowledge/modules/types/README.md`]: '# Types\n',
    });

    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('archive');
    expect(routedFacts[0]?.knowledgeSyncReasons).toEqual([]);
  });

  it('routes verified to knowledge-update when last_verified is an unparseable date', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/a-change/metadata.yaml`]: metadataYaml({
        name: 'a-change',
        status: 'verified',
        extra: 'related_modules:\n  - types\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: types\n    paths: [src/types]\n    keywords: [types]\n    last_verified: "not-a-date"\n',
      [`${CWD}/prospec/ai-knowledge/modules/types/README.md`]: '# Types\n',
    });

    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('knowledge-update');
    expect(routedFacts[0]?.knowledgeSyncReasons.map((r) => r.code)).toEqual(['KNOWLEDGE_UNSYNCED']);
  });
});

describe('status.service — actionable skill path (REQ-SERVICES-092)', () => {
  it('sets nextSkillPath from the first configured agent', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\nagents:\n  - claude\n',
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'plan',
        extra: passed('plan'),
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe('tasks');
    expect(report.changes[0]?.nextSkillPath).toBe('.claude/skills/prospec-tasks/SKILL.md');
  });

  it('leaves nextSkillPath absent when no agent is configured (never a hardcoded dir)', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\n',
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'plan',
        extra: passed('plan'),
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.nextSkillPath).toBeUndefined();
  });

  it('sets the canonical skill identity beside the path (REQ-SERVICES-092)', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\nagents:\n  - claude\n',
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'plan',
        extra: passed('plan'),
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.nextSkill).toBe('prospec-tasks');
    expect(report.changes[0]?.nextSkillPath).toBe('.claude/skills/prospec-tasks/SKILL.md');
  });

  it('keeps the identity when no agent is configured — only the fallback path is lost', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\n',
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'plan',
        extra: passed('plan'),
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.nextSkill).toBe('prospec-tasks');
    expect(report.changes[0]?.nextSkillPath).toBeUndefined();
  });

  it('keeps the identity when the config cannot be read at all', async () => {
    // A malformed .prospec.yaml costs the deployment root, not the station: the
    // identity comes from the route, which is computed from the change itself.
    vol.fromJSON({
      [`${CWD}/.prospec.yaml`]: 'project: [unclosed\n',
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'plan',
        extra: passed('plan'),
      }),
    });
    // An unreadable config assumes the plan pause, so the run opts out explicitly.
    const report = await execute({ cwd: CWD, env: { PROSPEC_PAUSE_AT: 'none' } });
    expect(report.changes[0]?.next).toBe('tasks');
    expect(report.changes[0]?.nextSkill).toBe('prospec-tasks');
    expect(report.changes[0]?.nextSkillPath).toBeUndefined();
  });

  it('names the identity of every station it routes to, and none at a terminal route', async () => {
    // Walk the statuses the router places differently, so an identity wired to one
    // station (or to the path resolver's station) cannot pass by coincidence.
    for (const [status, skill] of [
      ['story', 'prospec-plan'],
      ['plan', 'prospec-tasks'],
      ['tasks', 'prospec-implement'],
      ['implemented', 'prospec-review'],
    ] as const) {
      vol.reset();
      vol.fromJSON({
        [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\nagents:\n  - claude\n',
        [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({ name: 'add-auth', status, extra: passed(status) }),
      });
      const report = await execute({ cwd: CWD });
      expect(report.changes[0]?.nextSkill, status).toBe(skill);
    }
    // An archived change is not reported at all — there is no station to name.
    vol.reset();
    vol.fromJSON({
      [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\nagents:\n  - claude\n',
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({ name: 'add-auth', status: 'archived' }),
    });
    const archived = await execute({ cwd: CWD });
    expect(archived.changes).toHaveLength(0);
  });

  it('adds the identity without changing any routing verdict or touching the tree', async () => {
    const files = {
      [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\nagents:\n  - claude\n',
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'tasks',
        extra: passed('tasks'),
      }),
    };
    vol.fromJSON(files);
    const before = vol.toJSON();
    const report = await execute({ cwd: CWD });
    const route = report.changes[0]!;
    // Identity is additive: strip it and the route is exactly what it was.
    const { nextSkill, ...rest } = route;
    expect(nextSkill).toBe('prospec-implement');
    expect(rest.current).toBe('tasks');
    expect(rest.next).toBe('implement');
    expect(rest.code).toBe('LIFECYCLE_NEXT');
    expect(rest.blockingGates.length).toBeGreaterThan(0);
    expect(vol.toJSON()).toEqual(before);
  });
});

/**
 * The next station's reference map (REQ-SERVICES-111). Additive: every routing
 * field keeps its meaning, and the map is absent — never invented — when there is
 * no station to route to or no agent to resolve a path against.
 */
describe('status.service — next-station reference map (REQ-SERVICES-111)', () => {
  const project = (options: { agents?: string; status: string; scale?: string }) => {
    const files: Record<string, string> = {
      [`${CWD}/.prospec.yaml`]: `project:\n  name: test\n${options.agents ?? ''}`,
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: options.status,
        scale: options.scale,
        extra: passed(options.status),
      }),
    };
    vol.fromJSON(files);
  };

  it('lists the next station load points under the resolved host root', async () => {
    project({ agents: 'agents:\n  - claude\n', status: 'plan' });
    const report = await execute({ cwd: CWD });
    const route = report.changes[0]!;
    expect(route.next).toBe('tasks');
    expect(route.nextReferenceMap).toEqual([
      {
        phase: 'Startup Loading',
        referencePath: '.claude/skills/prospec-tasks/references/tasks-format.md',
        purpose: 'the tasks.md format and its task kind markers',
        loading: 'startup-mandatory',
      },
      {
        phase: 'Phase 3: Decompose by Architecture Layer',
        referencePath: '.claude/skills/prospec-tasks/references/tasks-format.md',
        purpose: 'the layer-order adaptation note the decomposition follows',
        loading: 'in-phase',
      },
      {
        phase: 'Phase 6: Task Contract & Verifier Audit',
        referencePath: '.claude/skills/prospec-tasks/references/tasks-verifier-rubric.md',
        purpose: 'the four audit dimensions and the verifier report schema',
        loading: 'in-phase',
      },
      {
        phase: 'Phase 6: Task Contract & Verifier Audit',
        referencePath: '.claude/skills/prospec-tasks/references/delegation-protocol.md',
        purpose: 'the receipt protocol and bounded wait for the verifier delegate',
        loading: 'in-phase',
      },
    ]);
  });

  it('uses the host root the action line resolved, not a hardcoded one', async () => {
    project({ agents: 'agents:\n  - codex\n', status: 'plan' });
    const report = await execute({ cwd: CWD });
    const route = report.changes[0]!;
    expect(route.nextSkillPath).toBe('.agents/skills/prospec-tasks/SKILL.md');
    for (const row of route.nextReferenceMap ?? []) {
      expect(row.referencePath.startsWith('.agents/skills/')).toBe(true);
    }
  });

  it('fabricates no path when the project configures no agent', async () => {
    project({ status: 'plan' });
    const route = (await execute({ cwd: CWD })).changes[0]!;
    expect(route.next).toBe('tasks');
    expect(route.nextSkillPath).toBeUndefined();
    expect(route.nextReferenceMap).toBeUndefined();
  });

  it('gives a reference-free next station an empty map, not a missing one', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\nagents:\n  - claude\n',
      // a stale (never-verified) module: the gap knowledge-update repairs
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'verified',
        extra: 'related_modules:\n  - types\n',
      }),
      [`${CWD}/prospec/ai-knowledge/module-map.yaml`]:
        'modules:\n  - name: types\n    paths: [src/types]\n    keywords: [types]\n',
      [`${CWD}/prospec/ai-knowledge/modules/types/README.md`]: '# Types\n',
    });
    const route = (await execute({ cwd: CWD })).changes[0]!;
    // prospec-knowledge-update ships no reference: an empty map, never an absent
    // one, so a reader can tell "nothing to read" from "nowhere to read it from".
    expect(route.next).toBe('knowledge-update');
    expect(route.nextReferenceMap).toEqual([]);
  });

  it.each([
    ['quick', 'tasks'],
    ['standard', 'tasks'],
    ['full', 'tasks'],
  ] as const)('routes %s to a map of the station it actually reaches', async (scale, next) => {
    project({ agents: 'agents:\n  - claude\n', status: 'plan', scale });
    const route = (await execute({ cwd: CWD })).changes[0]!;
    expect(route.next).toBe(next);
    expect((route.nextReferenceMap ?? []).length).toBeGreaterThan(0);
  });

  it('keeps a backfill station map to what backfill actually reads', async () => {
    const reviewed =
      'review_provenance:\n  digest: abc123\n  date: 2026-01-02\n';
    const at = (scale: string) =>
      vol.fromJSON({
        [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\nagents:\n  - claude\n',
        [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
          name: 'add-auth',
          status: 'implemented',
          scale,
          extra: reviewed,
        }),
      });

    at('backfill');
    const backfill = (await execute({ cwd: CWD })).changes[0]!;
    expect(backfill.next).toBe('verify');
    const backfillPhases = (backfill.nextReferenceMap ?? []).map((row) => row.phase);
    expect(backfillPhases).toContain('Entry Gate');

    vol.reset();
    at('standard');
    const standard = (await execute({ cwd: CWD })).changes[0]!;
    expect(standard.next).toBe('verify');
    const standardPhases = (standard.nextReferenceMap ?? []).map((row) => row.phase);
    expect(standardPhases).not.toContain('Entry Gate');
    // The backfill-only load points are the whole difference, and they are dropped
    // on a KNOWN scale rather than shown with a condition nobody can decide.
    expect(standardPhases.length).toBeLessThan(backfillPhases.length);
  });

});

describe('status.service — the map costs the status path no renderer', () => {
  it('imports neither the template renderer nor the sync service', async () => {
    const { readFileSync } = await vi.importActual<typeof import('node:fs')>('node:fs');
    const source = readFileSync(
      new URL('../../../src/services/status.service.ts', import.meta.url),
      'utf8',
    );
    const specifiers = [...source.matchAll(/^import[^']*'([^']+)'/gm)].map((match) => match[1]!);
    expect(specifiers).not.toContain('../lib/template.js');
    expect(specifiers).not.toContain('./agent-sync.service.js');
    // The map comes from the pure projection, which owns no renderer either.
    expect(specifiers).toContain('../lib/skill-reference-map.js');
  });
});

describe('status.service — latest planning verifier result (REQ-SERVICES-070 / issue #266)', () => {
  const log = (entries: string) =>
    vol.fromJSON({
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({ name: 'add-auth', status: 'plan', extra: `quality_log:\n${entries}` }),
    });
  const entry = (skill: string, result: string, warnings: string[] = []) =>
    `  - skill: ${skill}\n    date: 2026-01-02\n    result: ${result}\n    warnings:${warnings.length === 0 ? ' []' : ''}\n` +
    warnings.map((w) => `      - "${w}"\n`).join('');
  // What `change log --verifier-report` writes: the gate result PLUS the verifier's
  // own verdict as the provenance stamp the reader keys on.
  const sinkEntry = (skill: string, verdict: 'PASS' | 'WARN' | 'FLAWS', warnings: string[] = []) =>
    entry(skill, verdict === 'FLAWS' ? 'FAIL' : verdict, warnings).replace(/\n {4}warnings:/, `\n    verifier_verdict: ${verdict}\n    warnings:`);

  it('reads a recorded FAIL and routes back to plan', async () => {
    log(sinkEntry('prospec-plan', 'FLAWS', ['reuse: owner bypassed']));
    const report = await execute({ cwd: CWD });
    expect(routedFacts[0]?.lastPlanVerifierResult).toBe('FAIL');
    expect(routedFacts[0]?.lastTasksVerifierResult).toBeNull();
    expect(report.changes[0]?.next).toBe('plan');
    expect(report.changes[0]?.code).toBe('PLAN_VERIFIER_FAILED');
  });

  it("an Exit Gate WARN appended after the verifier FAIL does not hide it", async () => {
    log(sinkEntry('prospec-plan', 'FLAWS', ['reuse: owner bypassed']) + entry('prospec-plan', 'WARN', ['dependency-direction: minor note']));
    await execute({ cwd: CWD });
    expect(routedFacts[0]?.lastPlanVerifierResult).toBe('FAIL');
  });

  // Review pin (C-1): a WARN verdict the sink recorded IS the latest verifier result —
  // it must supersede the earlier FAIL, unlike a station's own Exit Gate WARN. The
  // two entries differ only by the sink's provenance stamp, so the reader keys on it.
  it('a verifier WARN recorded by the sink supersedes an earlier FAIL, while an Exit Gate WARN of the same shape does not', async () => {
    log(sinkEntry('prospec-plan', 'FLAWS', ['reuse: owner bypassed']) + sinkEntry('prospec-plan', 'WARN', ['blast_radius: wide']));
    const report = await execute({ cwd: CWD });
    expect(routedFacts[0]?.lastPlanVerifierResult).toBe('WARN');
    expect(report.changes[0]?.next).toBe('tasks');
  });

  // Review pin (C-2 / S-1): a station's Exit Gate FAIL (Constitution advisory, no
  // verifier stamp) is not a verifier result. The missing result leaves this change pending.
  it('an Exit Gate FAIL without the verifier stamp is not read as a verifier FAIL', async () => {
    log(entry('prospec-plan', 'FAIL', ['layering: MUST rule concern']));
    const report = await execute({ cwd: CWD });
    expect(routedFacts[0]?.lastPlanVerifierResult).toBeNull();
    expect(report.changes[0]).toMatchObject({ next: 'plan', code: 'PLAN_VERIFIER_PENDING' });
  });

  it.each(['plan', 'tasks'] as const)('preserves the legacy standalone override at %s without pending escalation', async status => {
    const extra = 'quality_log:\n' + entry(`prospec-${status}`, 'WARN', ['Manual override: legacy']);
    vol.fromJSON({ [`${CWD}/.prospec/changes/example/metadata.yaml`]: metadataYaml({ name: 'example', status, extra }) });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.next).toBe(status === 'plan' ? 'tasks' : 'implement');
  });

  it('a Break-Glass WARN (Manual override:) supersedes the FAIL, as does a later PASS', async () => {
    log(sinkEntry('prospec-plan', 'FLAWS') + entry('prospec-plan', 'WARN', ['Manual override: false positive on reuse']));
    await execute({ cwd: CWD });
    expect(routedFacts[0]?.lastPlanVerifierResult).toBe('WARN');
    log(sinkEntry('prospec-plan', 'FLAWS') + sinkEntry('prospec-plan', 'PASS'));
    routedFacts.length = 0;
    const report = await execute({ cwd: CWD });
    expect(routedFacts[0]?.lastPlanVerifierResult).toBe('PASS');
    expect(report.changes[0]?.next).toBe('tasks');
  });

  it('reads the tasks station independently and stays null without any entry', async () => {
    log(sinkEntry('prospec-tasks', 'FLAWS') + sinkEntry('prospec-plan', 'PASS'));
    await execute({ cwd: CWD });
    expect(routedFacts[0]?.lastTasksVerifierResult).toBe('FAIL');
    expect(routedFacts[0]?.lastPlanVerifierResult).toBe('PASS');
    vol.fromJSON({ [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({ name: 'add-auth', status: 'plan' }) });
    routedFacts.length = 0;
    await execute({ cwd: CWD });
    expect(routedFacts[0]?.lastPlanVerifierResult).toBeNull();
  });

  it('routes a verified change whose latest grade is C back to verify (REQ-LIB-035)', async () => {
    vol.fromJSON({
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
        name: 'add-auth',
        status: 'verified',
        extra:
          'quality_log:\n' +
          '  - skill: prospec-verify\n    date: 2026-01-02\n    result: PASS\n    warnings: []\n    grade: A\n' +
          '  - skill: prospec-verify\n    date: 2026-01-03\n    result: FAIL\n    warnings: []\n    grade: C\n',
      }),
    });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.status).toBe('verified');
    expect(report.changes[0]?.next).toBe('verify');
    expect(report.changes[0]?.code).toBe('VERIFY_GRADE_BELOW_BAR');
  });
});

describe('status.service — opt-in plan sign-off pause (REQ-SERVICES-116)', () => {
  const PAUSED_CONFIG = 'project:\n  name: test\nagents:\n  - claude\nworkflow:\n  pause_at:\n    - plan\n';
  const planChange = (log: string) => ({
    [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
      name: 'add-auth',
      status: 'plan',
      scale: 'full',
      extra: `quality_log:\n${log}`,
    }),
  });
  const VERIFIER_WARN =
    '  - skill: prospec-plan\n    date: 2026-01-02\n    result: WARN\n    warnings:\n      - sizing note\n    verifier_verdict: WARN\n';
  const SIGNOFF =
    '  - skill: prospec-plan\n    date: 2026-01-03\n    result: PASS\n    warnings: []\n    signoff_option: option-a\n';

  it('fills pauseAtPlan from the config and halts a full plan awaiting sign-off without enrichment', async () => {
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: PAUSED_CONFIG, ...planChange(VERIFIER_WARN) });
    const report = await execute({ cwd: CWD, env: {} });
    expect(routedFacts[0]?.pauseAtPlan).toBe(true);
    expect(routedFacts[0]?.planSignedOff).toBe(false);
    const route = report.changes[0]!;
    expect(route.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    expect(route.next).toBeNull();
    expect(route.nextSkill).toBeUndefined();
    expect(route.nextSkillPath).toBeUndefined();
    expect(route.nextReferenceMap).toBeUndefined();
  });

  it('lets an empty PROSPEC_PAUSE_AT override the committed pause', async () => {
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: PAUSED_CONFIG, ...planChange(VERIFIER_WARN) });
    const report = await execute({ cwd: CWD, env: { PROSPEC_PAUSE_AT: '' } });
    expect(routedFacts[0]?.pauseAtPlan).toBe(false);
    expect(report.changes[0]?.next).toBe('tasks');
  });

  it('lets PROSPEC_PAUSE_AT=plan pause a project whose config sets none', async () => {
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\n', ...planChange(VERIFIER_WARN) });
    const report = await execute({ cwd: CWD, env: { PROSPEC_PAUSE_AT: 'plan' } });
    expect(report.changes[0]?.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
  });

  it('releases the pause on a fresh sign-off, and the sign-off never masks the plan WARN', async () => {
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: PAUSED_CONFIG, ...planChange(VERIFIER_WARN + SIGNOFF) });
    const report = await execute({ cwd: CWD, env: {} });
    expect(routedFacts[0]?.planSignedOff).toBe(true);
    expect(report.changes[0]?.next).toBe('tasks');
    expect(routedFacts[0]?.unresolvedWarnings).toEqual([
      { skill: 'prospec-plan', warning: 'sizing note', date: '2026-01-02' },
    ]);
    // the sign-off is neither a verifier result nor a FLAWS-streak reset input
    expect(routedFacts[0]?.lastPlanVerifierResult).toBe('WARN');
    expect(routedFacts[0]?.planFlawsStreak).toBe(0);
  });

  it('pauses again when a newer plan verifier result follows the sign-off', async () => {
    const REVERIFIED =
      '  - skill: prospec-plan\n    date: 2026-01-04\n    result: PASS\n    warnings: []\n    verifier_verdict: PASS\n';
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: PAUSED_CONFIG, ...planChange(VERIFIER_WARN + SIGNOFF + REVERIFIED) });
    const report = await execute({ cwd: CWD, env: {} });
    expect(routedFacts[0]?.planSignedOff).toBe(false);
    expect(report.changes[0]?.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
  });

  it('keeps a committed pause when an unrelated config field fails validation', async () => {
    const invalidElsewhere = `${PAUSED_CONFIG}  max_station_retries: "3"\n`;
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: invalidElsewhere, ...planChange(VERIFIER_WARN) });
    const report = await execute({ cwd: CWD, env: {} });
    expect(routedFacts[0]?.pauseAtPlan).toBe(true);
    expect(report.changes[0]?.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
  });

  it('fails closed when .prospec.yaml is not YAML at all — naming why — unless PROSPEC_PAUSE_AT decides', async () => {
    // Never opted in: the pause is assumed only because the file cannot prove it off.
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\nbad: [unclosed\n', ...planChange(VERIFIER_WARN) });
    const route = (await execute({ cwd: CWD, env: {} })).changes[0]!;
    expect(route.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    expect(route.reasons.join(' ')).toContain('.prospec.yaml is not parseable YAML, so the pause is assumed rather than read');
    const overridden = (await execute({ cwd: CWD, env: { PROSPEC_PAUSE_AT: 'none' } })).changes[0]!;
    expect(overridden.next).toBe('tasks');
    expect(overridden.reasons.join(' ')).not.toContain('pause is assumed');
    // an override that pauses decided it, so nothing was assumed
    const envPaused = (await execute({ cwd: CWD, env: { PROSPEC_PAUSE_AT: 'plan' } })).changes[0]!;
    expect(envPaused.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    expect(envPaused.reasons.join(' ')).not.toContain('pause is assumed');
  });

  it('discloses the assumed pause only on the routes the pause produces', async () => {
    const unparseable = 'project:\n  name: test\nbad: [unclosed\n';
    const tasksChange = {
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({ name: 'add-auth', status: 'tasks', scale: 'full' }),
    };
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: unparseable, ...tasksChange });
    expect((await execute({ cwd: CWD, env: {} })).changes[0]?.reasons.join(' ')).not.toContain('pause is assumed');
    vol.reset();
    vol.fromJSON({
      [`${CWD}/.prospec.yaml`]: unparseable,
      [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({ name: 'add-auth', status: 'plan', scale: 'full' }),
    });
    const pending = (await execute({ cwd: CWD, env: {} })).changes[0]!;
    expect(pending.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    expect(pending.reasons.join(' ')).toContain('pause is assumed rather than read');
  });

  it('fails closed, naming the error, when .prospec.yaml exists but cannot be read', async () => {
    vol.fromJSON(planChange(VERIFIER_WARN));
    vol.mkdirSync(`${CWD}/.prospec.yaml`);
    const route = (await execute({ cwd: CWD, env: {} })).changes[0]!;
    expect(route.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    expect(route.reasons.join(' ')).toContain('.prospec.yaml cannot be read (EISDIR)');
  });

  it('reads an absent .prospec.yaml as no pause, and discloses nothing on a readable one', async () => {
    vol.fromJSON(planChange(VERIFIER_WARN));
    expect((await execute({ cwd: CWD, env: {} })).changes[0]?.next).toBe('tasks');
    vol.reset();
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: PAUSED_CONFIG, ...planChange(VERIFIER_WARN) });
    expect((await execute({ cwd: CWD, env: {} })).changes[0]?.reasons.join(' ')).not.toContain('pause is assumed');
  });

  it('rejects an invalid pause setting before any route — with a change in flight', async () => {
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: PAUSED_CONFIG, ...planChange(VERIFIER_WARN) });
    await expect(execute({ cwd: CWD, env: { PROSPEC_PAUSE_AT: 'bogus' } })).rejects.toMatchObject({ code: 'PAUSE_AT_INVALID' });
    expect(routedFacts).toEqual([]);
  });

  it('rejects an invalid pause setting in the clean state too, including a mistyped config shape', async () => {
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\nworkflow:\n  pause_at: plan\n' });
    await expect(execute({ cwd: CWD, env: {} })).rejects.toMatchObject({ code: 'PAUSE_AT_INVALID' });
  });

  it('defaults to process.env when no env is injected', async () => {
    vi.stubEnv('PROSPEC_PAUSE_AT', 'plan');
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: 'project:\n  name: test\n', ...planChange(VERIFIER_WARN) });
    const report = await execute({ cwd: CWD });
    expect(report.changes[0]?.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
  });

  it('leaves the filesystem byte-identical while paused', async () => {
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: PAUSED_CONFIG, ...planChange(VERIFIER_WARN) });
    const before = vol.toJSON();
    await execute({ cwd: CWD, env: {} });
    expect(vol.toJSON()).toEqual(before);
  });
});

describe('status.service — per-change plan pause and plan-version binding (REQ-SERVICES-116)', () => {
  const CONFIG = 'project:\n  name: test\nagents:\n  - claude\n';
  const PLAN = '# Plan v1\n';
  const DELTA = '# Delta\n';
  const V1 = planVersionDigest(PLAN, DELTA);
  const verifier = (digest?: string) =>
    '  - skill: prospec-plan\n    date: 2026-01-02\n    result: PASS\n    warnings: []\n    verifier_verdict: PASS\n' +
    (digest === undefined ? '' : `    audited_plan_digest: ${digest}\n`);
  const signoff = (option: string, digest?: string) =>
    `  - skill: prospec-plan\n    date: 2026-01-03\n    result: PASS\n    warnings: []\n    signoff_option: ${option}\n` +
    (digest === undefined ? '' : `    signoff_plan_digest: ${digest}\n`);
  const change = (o: { scale?: string; source?: string; log: string; plan?: string; premise?: boolean; config?: string }) => ({
    [`${CWD}/.prospec.yaml`]: o.config ?? CONFIG,
    [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
      name: 'add-auth',
      status: 'plan',
      scale: o.scale ?? 'standard',
      extra: `quality_log:\n${o.log}` + (o.premise === false ? '' : 'premise_version: 1\n'),
    }),
    [`${CWD}/.prospec/changes/add-auth/proposal.md`]: premiseProposal({ ...verifiedPremise, source: o.source ?? 'ai-proposed' }),
    [`${CWD}/.prospec/changes/add-auth/plan.md`]: o.plan ?? PLAN,
    [`${CWD}/.prospec/changes/add-auth/delta-spec.md`]: DELTA,
  });

  it.each(['standard', 'full'])('pauses a %s change with a verified ai-proposed Premise and no pause configured', async (scale) => {
    vol.fromJSON(change({ scale, log: verifier(V1) }));
    const route = (await execute({ cwd: CWD, env: {} })).changes[0]!;
    expect(routedFacts[0]?.pauseAtPlan).toBe(true);
    expect(route.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    expect(route.reasons.join(' ')).toContain('Premise source is ai-proposed');
    expect(route.reasons.join(' ')).toContain('re-scope, break-glass-override, breaking-change');
  });

  it.each(['user-observation', 'third-party-report'])('continues a %s Premise when no pause is configured', async (source) => {
    vol.fromJSON(change({ source, log: verifier(V1) }));
    const route = (await execute({ cwd: CWD, env: {} })).changes[0]!;
    expect(routedFacts[0]?.pauseAtPlan).toBe(false);
    expect(route.next).toBe('tasks');
  });

  it('never infers a source for a legacy change', async () => {
    vol.fromJSON(change({ premise: false, log: verifier(V1) }));
    expect((await execute({ cwd: CWD, env: {} })).changes[0]?.next).toBe('tasks');
  });

  it('lets an explicit PROSPEC_PAUSE_AT release the AI-proposed default', async () => {
    for (const value of ['none', '']) {
      routedFacts.length = 0;
      vol.reset();
      vol.fromJSON(change({ log: verifier(V1) }));
      expect((await execute({ cwd: CWD, env: { PROSPEC_PAUSE_AT: value } })).changes[0]?.next, value).toBe('tasks');
    }
  });

  it('names no AI cause when the config pause alone would pause', async () => {
    vol.fromJSON(change({ config: `${CONFIG}workflow:\n  pause_at: [plan]\n`, log: verifier(V1) }));
    const route = (await execute({ cwd: CWD, env: {} })).changes[0]!;
    expect(route.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    expect(route.reasons.join(' ')).not.toContain('Premise source is ai-proposed');
  });

  it('releases the pause on a sign-off of the current version, and re-pauses after the plan changes', async () => {
    vol.fromJSON(change({ log: verifier(V1) + signoff('plan', V1) }));
    expect((await execute({ cwd: CWD, env: {} })).changes[0]?.next).toBe('tasks');
    expect(routedFacts[0]).toMatchObject({ planSignedOff: true, planChangedSinceVerifier: false });

    routedFacts.length = 0;
    vol.reset();
    vol.fromJSON(change({ log: verifier(V1) + signoff('plan', V1), plan: '# Plan v2\n' }));
    const route = (await execute({ cwd: CWD, env: {} })).changes[0]!;
    expect(routedFacts[0]).toMatchObject({ planSignedOff: false, planChangedSinceVerifier: true });
    expect(route.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    expect(route.blockingGates.join(' ')).toContain('change direction --request');
  });

  it('never lets a plan-version sign-off release a full-scale pause', async () => {
    vol.fromJSON(change({ scale: 'full', log: verifier(V1) + signoff('plan', V1) }));
    expect(routedFacts.length).toBe(0);
    const route = (await execute({ cwd: CWD, env: {} })).changes[0]!;
    expect(routedFacts[0]?.planSignedOff).toBe(false);
    expect(route.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
  });

  it('rejects an invalid workflow.always_escalate before any route, clean state included', async () => {
    vol.fromJSON(change({ config: `${CONFIG}workflow:\n  always_escalate: [rescope]\n`, log: verifier(V1) }));
    await expect(execute({ cwd: CWD, env: {} })).rejects.toMatchObject({ code: 'ALWAYS_ESCALATE_INVALID' });
    expect(routedFacts).toEqual([]);
    vol.reset();
    vol.fromJSON({ [`${CWD}/.prospec.yaml`]: `${CONFIG}workflow:\n  always_escalate: re-scope\n` });
    await expect(execute({ cwd: CWD, env: {} })).rejects.toMatchObject({ code: 'ALWAYS_ESCALATE_INVALID' });
  });

  it('routes a pending ai-proposed Premise to explore — a sign-off cannot stand in for verification', async () => {
    const files = change({ log: verifier(V1) });
    files[`${CWD}/.prospec/changes/add-auth/proposal.md`] = premiseProposal({
      ...verifiedPremise, verification: { ...verifiedPremise.verification, status: 'pending' },
    });
    vol.fromJSON(files);
    const route = (await execute({ cwd: CWD, env: {} })).changes[0]!;
    expect(route.code).toBe('PREMISE_INCOMPLETE');
    expect(route.next).toBe('explore');
  });

  it('pauses a standard user-observation change when the config or the env opts in', async () => {
    vol.fromJSON(change({ source: 'user-observation', config: `${CONFIG}workflow:\n  pause_at: [plan]\n`, log: verifier(V1) }));
    expect((await execute({ cwd: CWD, env: {} })).changes[0]?.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    vol.reset();
    vol.fromJSON(change({ source: 'user-observation', log: verifier(V1) }));
    expect((await execute({ cwd: CWD, env: { PROSPEC_PAUSE_AT: 'plan' } })).changes[0]?.code).toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
  });

  it('keeps every category when .prospec.yaml cannot be parsed, and says so when the list is empty', async () => {
    vol.fromJSON(change({ config: 'project: [unclosed\n', log: verifier(V1) }));
    expect((await execute({ cwd: CWD, env: {} })).changes[0]!.reasons.join(' ')).toContain(
      're-scope, break-glass-override, breaking-change',
    );
    vol.reset();
    vol.fromJSON(change({ config: `${CONFIG}workflow:\n  always_escalate: []\n`, log: verifier(V1) }));
    expect((await execute({ cwd: CWD, env: {} })).changes[0]!.reasons.join(' ')).toContain('workflow.always_escalate: none configured');
  });

  it('still reads and validates always_escalate when another config field fails validation', async () => {
    const invalidElsewhere = `${CONFIG}workflow:\n  max_station_retries: "3"\n`;
    vol.fromJSON(change({ config: `${invalidElsewhere}  always_escalate: [rescope]\n`, log: verifier(V1) }));
    await expect(execute({ cwd: CWD, env: {} })).rejects.toMatchObject({ code: 'ALWAYS_ESCALATE_INVALID' });
    vol.reset();
    vol.fromJSON(change({ config: `${invalidElsewhere}  always_escalate: [re-scope]\n`, log: verifier(V1) }));
    const reasons = (await execute({ cwd: CWD, env: {} })).changes[0]!.reasons.join(' ');
    expect(reasons).toContain('workflow.always_escalate: re-scope —');
  });

  it('never pauses a quick change at plan, even under a configured pause: its contract has no plan', async () => {
    vol.fromJSON(change({ scale: 'quick', config: `${CONFIG}workflow:\n  pause_at: [plan]\n`, log: verifier(V1) }));
    const route = (await execute({ cwd: CWD, env: {} })).changes[0]!;
    expect(routedFacts[0]?.pauseAtPlan).toBe(true);
    expect(route.code).not.toBe('AWAITING_HUMAN_PLAN_SIGNOFF');
    expect(route.code).not.toBe('PLAN_VERIFIER_PENDING');
    expect(route.next).toBe('tasks');
  });

  it.each(['quick', 'backfill'])('gives a %s change no AI-proposed default: its Premise is exempt and names no source', async (scale) => {
    vol.fromJSON(change({ scale, log: verifier(V1) }));
    const route = (await execute({ cwd: CWD, env: {} })).changes[0]!;
    expect(route.premise?.state).toBe('exempt');
    expect(routedFacts[0]?.pauseAtPlan).toBe(false);
  });

  it('names the configured categories on the AWAITING route', async () => {
    vol.fromJSON(change({ config: `${CONFIG}workflow:\n  always_escalate: [breaking-change]\n`, log: verifier(V1) }));
    const reasons = (await execute({ cwd: CWD, env: {} })).changes[0]!.reasons.join(' ');
    expect(reasons).toContain('breaking-change');
    expect(reasons).not.toContain('break-glass-override');
  });
});

describe('verifyBelowBarStreak (REQ-SERVICES-070, REQ-TESTS-122)', () => {
  it('returns 0 when quality_log is undefined or empty', () => {
    expect(verifyBelowBarStreak(undefined)).toBe(0);
    expect(verifyBelowBarStreak([])).toBe(0);
  });

  it('ignores entries from other skills and entries without grades', () => {
    const log = [
      { skill: 'prospec-plan', grade: 'C' as const },
      { skill: 'prospec-verify' },
      { skill: 'prospec-tasks' },
    ];
    expect(verifyBelowBarStreak(log)).toBe(0);
  });

  it('counts consecutive below-bar grades (B, C, D) from the tail', () => {
    expect(verifyBelowBarStreak([{ skill: 'prospec-verify', grade: 'B' }])).toBe(1);
    expect(verifyBelowBarStreak([{ skill: 'prospec-verify', grade: 'C' }])).toBe(1);
    expect(verifyBelowBarStreak([{ skill: 'prospec-verify', grade: 'D' }])).toBe(1);

    const consecutive = [
      { skill: 'prospec-verify', grade: 'B' as const },
      { skill: 'prospec-verify', grade: 'C' as const },
      { skill: 'prospec-verify', grade: 'D' as const },
    ];
    expect(verifyBelowBarStreak(consecutive)).toBe(3);
  });

  it('resets streak on passing grade S or A', () => {
    const resetByS = [
      { skill: 'prospec-verify', grade: 'C' as const },
      { skill: 'prospec-verify', grade: 'S' as const },
    ];
    expect(verifyBelowBarStreak(resetByS)).toBe(0);

    const resetByA = [
      { skill: 'prospec-verify', grade: 'D' as const },
      { skill: 'prospec-verify', grade: 'A' as const },
    ];
    expect(verifyBelowBarStreak(resetByA)).toBe(0);

    const trailingAfterReset = [
      { skill: 'prospec-verify', grade: 'C' as const },
      { skill: 'prospec-verify', grade: 'S' as const },
      { skill: 'prospec-verify', grade: 'B' as const },
      { skill: 'prospec-verify', grade: 'D' as const },
    ];
    expect(verifyBelowBarStreak(trailingAfterReset)).toBe(2);
  });
});

describe('planningFlawsStreak (REQ-SERVICES-070, REQ-TESTS-122)', () => {
  it('returns 0 when quality_log is undefined or empty', () => {
    expect(planningFlawsStreak(undefined, 'prospec-plan')).toBe(0);
    expect(planningFlawsStreak([], 'prospec-plan')).toBe(0);
  });

  it('ignores unstamped Exit Gate FAIL and entries for other skills', () => {
    const log = [
      { skill: 'prospec-tasks', result: 'FAIL', verifier_verdict: 'FLAWS' },
      { skill: 'prospec-plan', result: 'FAIL' }, // unstamped Exit Gate
      { skill: 'prospec-plan', result: 'FAIL', warnings: ['some advisory'] }, // unstamped Exit Gate
    ];
    expect(planningFlawsStreak(log, 'prospec-plan')).toBe(0);
    expect(planningFlawsStreak(log, 'prospec-tasks')).toBe(1);
  });

  it('counts consecutive stamped FLAWS entries', () => {
    const log = [
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
    ];
    expect(planningFlawsStreak(log, 'prospec-plan')).toBe(3);
  });

  it('unstamped Exit Gate entries between FLAWS do not hide or reset the streak', () => {
    const log = [
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
      { skill: 'prospec-plan', result: 'WARN', warnings: ['some exit gate warning'] },
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
    ];
    expect(planningFlawsStreak(log, 'prospec-plan')).toBe(2);
  });

  it('resets streak on stamped PASS or WARN', () => {
    const passReset = [
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
      { skill: 'prospec-plan', result: 'PASS', verifier_verdict: 'PASS' },
    ];
    expect(planningFlawsStreak(passReset, 'prospec-plan')).toBe(0);

    const warnReset = [
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
      { skill: 'prospec-plan', result: 'WARN', verifier_verdict: 'WARN' },
    ];
    expect(planningFlawsStreak(warnReset, 'prospec-plan')).toBe(0);

    const trailingAfterPass = [
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
      { skill: 'prospec-plan', result: 'PASS', verifier_verdict: 'PASS' },
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
    ];
    expect(planningFlawsStreak(trailingAfterPass, 'prospec-plan')).toBe(1);
  });

  it('resets streak on Break-Glass WARN (Manual override:)', () => {
    const breakGlass = [
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
      { skill: 'prospec-plan', result: 'WARN', warnings: ['Manual override: accepted design trade-off'] },
    ];
    expect(planningFlawsStreak(breakGlass, 'prospec-plan')).toBe(0);

    const trailingAfterBreakGlass = [
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
      { skill: 'prospec-plan', result: 'WARN', warnings: ['  Manual override: trimmed whitespace accepted'] },
      { skill: 'prospec-plan', result: 'FAIL', verifier_verdict: 'FLAWS' },
    ];
    expect(planningFlawsStreak(trailingAfterBreakGlass, 'prospec-plan')).toBe(1);
  });
});


describe('status durable escalation history', () => {
  it('normalizes padded legacy grades for routing and the retry limit', async () => {
    const row = '  - { skill: " prospec-verify ", date: "2026-10-01", result: FAIL, grade: C, warnings: [] }\n';
    for (const n of [1, 3]) {
      vol.fromJSON({
        [`${CWD}/.prospec.yaml`]: 'project: { name: test }\n',
        [`${CWD}/.prospec/changes/example/metadata.yaml`]: metadataYaml({
          name: 'example', status: 'verified', extra: 'quality_log:\n' + row.repeat(n),
        }),
      });
      const route = (await execute({ cwd: CWD })).changes[0]!;
      expect(route.code).toBe(n === 1 ? 'VERIFY_GRADE_BELOW_BAR' : 'ESCALATE_TO_HUMAN');
      if (n === 3) expect(route.escalationHistory?.pending?.station).toBe('prospec-verify');
    }
  });

  it('uses a non-default retry bound and does not turn a legacy override into admission', async () => {
    const metadata = `${CWD}/.prospec/changes/escalating/metadata.yaml`;
    vol.fromJSON({
      [`${CWD}/.prospec.yaml`]: 'version: "1.0"\nproject:\n  name: test\nworkflow:\n  max_station_retries: 2\n',
      [metadata]: metadataYaml({ name: 'escalating', status: 'plan', extra: `quality_log:
  - { skill: prospec-plan, date: '2026-10-01', result: FAIL, verifier_verdict: FLAWS }
  - { skill: prospec-plan, date: '2026-10-02', result: FAIL, verifier_verdict: FLAWS }
  - { skill: prospec-plan, date: '2026-10-03', result: WARN, warnings: ['Manual override: historical explanation'] }
` }),
    });
    const before = vol.toJSON();
    const result = await execute({ cwd: CWD });
    expect(result.changes[0]).toMatchObject({ next: null, escalation: { ordinal: 1, trigger: 'station_retry_limit_exceeded' } });
    expect(result.changes[0]?.escalationHistory?.events).toHaveLength(1);
    expect(result.changes[0]?.escalationHistory?.grants[0]).toMatchObject({ legacy: true, grant_id: null });
    expect(vol.toJSON()).toEqual(before);
  });
  it('preserves a resolved event and its reason after a later PASS', async () => {
    vol.fromJSON({ [`${CWD}/.prospec/changes/escalating/metadata.yaml`]: metadataYaml({ name: 'escalating', status: 'plan', extra: `quality_log:
  - { skill: prospec-escalation, date: '2026-10-01', result: WARN, escalation: { kind: trigger, station: prospec-plan, event_id: e1, trigger: station_retry_limit_exceeded } }
  - { skill: prospec-escalation, date: '2026-10-01', result: WARN, escalation: { kind: override, station: prospec-plan, event_id: e1, grant_id: g1, reason: inspected design } }
  - { skill: prospec-plan, date: '2026-10-02', result: PASS, verifier_verdict: PASS }
  - { skill: prospec-escalation, date: '2026-10-02', result: WARN, escalation: { kind: resolve, station: prospec-plan, event_id: e1 } }
` }) });
    const route = (await execute({ cwd: CWD })).changes[0]!;
    expect(route.escalationHistory?.pending).toBeNull();
    expect(route.escalationHistory?.events).toHaveLength(1);
    expect(route.escalationHistory?.grants[0]).toMatchObject({ reason: 'inspected design', expired: true });
    expect(route.next).toBe('tasks');
  });
});


it('R330-R2-1: an old review breaker followed by clean review preserves history without rerouting a verified change', async () => {
  vol.fromJSON({
    [`${CWD}/.prospec/changes/add-auth/metadata.yaml`]: metadataYaml({
      name: 'add-auth', status: 'verified', extra: `review_provenance:
  digest: reviewed
  date: 2026-09-01
quality_log:
  - skill: prospec-review
    date: 2026-09-01
    result: WARN
    round: 3
    warnings: ['circuit breaker tripped: max_rounds_exceeded']
  - skill: prospec-review
    date: 2026-09-02
    result: PASS
    round: 4
    criticals_found: 0
    criticals_fixed: 0
    majors: 0
    warnings: []
  - skill: prospec-review
    date: 2026-09-02
    result: PASS
    warnings: []
  - skill: prospec-verify
    date: 2026-09-02
    result: PASS
    grade: S
    warnings: []
`,
    }),
  });
  const report = await execute({ cwd: CWD });
  expect(report.errors).toEqual([]);
  expect(report.changes[0]?.escalationHistory?.events).toHaveLength(1);
  expect.soft(report.changes[0]?.escalationHistory?.pending).toBeNull();
  expect(report.changes[0]?.next).toBe('archive');
});

describe('status.service — scoped test tier (REQ-CLI-067)', () => {
  const evidence = (tier?: string) => `test_attempt:\n  id: a1\n  outcome: passed\n${tier ? `  tier: ${tier}\n` : ''}`;
  const changeWith = (extra: string) => ({
    [`${CWD}/.prospec/changes/add-widget/metadata.yaml`]: metadataYaml({ name: 'add-widget', status: 'implemented', extra }),
  });

  it('carries testTier: scoped into the facts and the route when the latest attempt is scoped', async () => {
    vol.fromJSON(changeWith(evidence('scoped')));
    const report = await execute({ cwd: CWD });
    expect(routedFacts[0]?.testTier).toBe('scoped');
    expect(report.changes[0]?.testTier).toBe('scoped');
  });

  it.each([['a full attempt', evidence()], ['no test evidence', ''], ['an unrecognized tier', evidence('weird')]])(
    'omits the key for %s', async (_n, extra) => {
      vol.fromJSON(changeWith(extra));
      const report = await execute({ cwd: CWD });
      expect(Object.hasOwn(routedFacts[0] as object, 'testTier')).toBe(false);
      expect(Object.hasOwn(report.changes[0] as object, 'testTier')).toBe(false);
    });
});

it('keeps malformed directories isolated and routes existing metadata ahead of draft inspection', async () => {
  const draft = '**Feature:** draft\n**Story:** US-1\n[NEEDS CLARIFICATION]';
  vol.fromJSON({
    '.prospec.yaml': 'project: { name: test }\n',
    '.prospec/changes/review/backfill-draft.md': draft,
    '.prospec/changes/invalid/backfill-draft.md': 'no headers',
    '.prospec/changes/mixed/backfill-draft.md': draft,
    '.prospec/changes/mixed/proposal.md': 'partial',
    '.prospec/changes/bad/backfill-draft.md': draft,
    '.prospec/changes/bad/metadata.yaml': 'invalid',
    '.prospec/changes/started/backfill-draft.md': draft,
    '.prospec/changes/started/metadata.yaml': metadataYaml({ name: 'started', status: 'story', scale: 'backfill' }),
  }, CWD);
  const report = await execute({ cwd: CWD });
  expect(report.backfillDrafts).toEqual([{ name: 'review', action: 'review-backfill-draft' }]);
  expect(report.errors.map(e => e.name)).toEqual(['bad', 'invalid', 'mixed']);
  expect(report.changes).toMatchObject([{ name: 'started', code: 'PROMOTION_INCOMPLETE' }]);
});
