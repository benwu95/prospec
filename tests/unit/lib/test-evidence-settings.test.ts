import { describe, expect, it } from 'vitest';
import { resolveTestEvidenceSettings, type TestEvidenceSettings } from '../../../src/lib/config.js';
import { ProspecConfigSchema, type ProspecConfig } from '../../../src/types/config.js';

type Flag = boolean | undefined;
interface Row { scope?: 'repository' | 'change'; exclude?: Flag; fullRun?: Flag; merge?: Flag }

const FLAGS: Flag[] = [undefined, true, false];

function configOf({ scope, exclude, fullRun, merge }: Row): ProspecConfig | null {
  const test_evidence = {
    ...(scope === undefined ? {} : { scope }),
    ...(scope === 'change' ? { base: 'refs/heads/trunk' } : {}),
    ...(exclude === undefined ? {} : { exclude_knowledge: exclude }),
    ...(fullRun === undefined ? {} : { reuse_full_run: fullRun }),
    ...(merge === undefined ? {} : { reuse_after_merge: merge }),
  };
  const parsed = ProspecConfigSchema.safeParse({ project: { name: 'fixture' }, test_evidence });
  return parsed.success ? parsed.data : null;
}

const rows: Row[] = [undefined, 'repository' as const, 'change' as const].flatMap(scope =>
  FLAGS.flatMap(exclude => FLAGS.flatMap(fullRun => FLAGS.map(merge => ({ scope, exclude, fullRun, merge })))));
const valid = rows.flatMap(row => {
  const config = configOf(row);
  return config ? [{ row, settings: resolveTestEvidenceSettings(config) }] : [];
});

describe('resolveTestEvidenceSettings (REQ-LIB-124)', () => {
  it('covers every schema-valid combination of scope and the three booleans', () => {
    // 2 repository spellings × 27 flag combinations, plus change scope without `exclude_knowledge: true`.
    expect(valid).toHaveLength(54 + 18);
  });

  it('resolves a configuration without the key to the defaults', () => {
    const expected: TestEvidenceSettings = {
      scope: 'repository', knowledgeExclusion: 'default', fullRunReuse: false, mergeReuse: false, reuseAssessable: true,
    };
    expect(resolveTestEvidenceSettings(ProspecConfigSchema.parse({ project: { name: 'fixture' } }))).toEqual(expected);
    expect(resolveTestEvidenceSettings(configOf({})!)).toEqual(expected);
  });

  it.each<[Row, TestEvidenceSettings]>([
    [{ exclude: true, fullRun: true },
      { scope: 'repository', knowledgeExclusion: 'explicit', fullRunReuse: false, mergeReuse: false, reuseAssessable: true }],
    [{ exclude: false },
      { scope: 'repository', knowledgeExclusion: 'off', fullRunReuse: true, mergeReuse: false, reuseAssessable: true }],
    [{ scope: 'repository', exclude: false, fullRun: false, merge: true },
      { scope: 'repository', knowledgeExclusion: 'off', fullRunReuse: false, mergeReuse: false, reuseAssessable: false }],
    [{ scope: 'change' },
      { scope: 'change', knowledgeExclusion: 'off', fullRunReuse: false, mergeReuse: true, reuseAssessable: true }],
    [{ scope: 'change', exclude: false, fullRun: true, merge: false },
      { scope: 'change', knowledgeExclusion: 'off', fullRunReuse: false, mergeReuse: false, reuseAssessable: true }],
  ])('resolves %j', (row, expected) => {
    expect(resolveTestEvidenceSettings(configOf(row)!)).toEqual(expected);
  });

  it('keeps each field within its rule across every combination', () => {
    for (const { row, settings } of valid) {
      const change = row.scope === 'change';
      expect(settings.scope, JSON.stringify(row)).toBe(change ? 'change' : 'repository');
      expect(settings.knowledgeExclusion, JSON.stringify(row)).toBe(
        change || row.exclude === false ? 'off' : row.exclude === true ? 'explicit' : 'default');
      expect(settings.fullRunReuse, JSON.stringify(row)).toBe(!change && row.exclude === false && row.fullRun !== false);
      expect(settings.mergeReuse, JSON.stringify(row)).toBe(change && row.merge !== false);
      expect(settings.reuseAssessable, JSON.stringify(row)).toBe(
        change || row.exclude !== false || row.fullRun !== false);
    }
  });

  it('turns reuse assessment off only for the repository-input policy without full-run reuse', () => {
    const off = valid.filter(({ settings }) => !settings.reuseAssessable).map(({ row }) => row);
    expect(off.every(row => row.scope !== 'change' && row.exclude === false && row.fullRun === false)).toBe(true);
    expect(off).toHaveLength(6);
  });
});
