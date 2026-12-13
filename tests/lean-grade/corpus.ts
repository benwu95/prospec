import type { QualityDimension } from '../../src/types/change.js';

type Result = QualityDimension['result'];
export interface Input {
  machine: Result[];
  fresh: Result[];
  session: Result[];
  extraFresh: Result[];
  extraSession: Result[];
  warnings: number;
}

const empty: Input = { machine: [], fresh: [], session: [], extraFresh: [], extraSession: [], warnings: 0 };

const anchors: [Partial<Input>, string][] = [
  [{ machine: ['FAIL'], session: ['PASS'] }, 'C C false'],
  [{ session: ['FAIL'] }, 'C C false'],
  [{ machine: ['FAIL', 'FAIL'] }, 'C C false'],
  [{ fresh: ['FAIL', 'FAIL', 'FAIL'] }, 'D D false'],
  [{ machine: ['WARN', 'WARN'], warnings: 2 }, 'A A true'],
  [{ machine: ['WARN', 'WARN', 'not-adjudicated'] }, 'B B false'],
  [{ machine: ['WARN', 'WARN', 'WARN'] }, 'B B false'],
  [{ warnings: 3 }, 'B B false'],
  [{ fresh: ['not-adjudicated'] }, 'A A true'],
  [{ session: ['not-applicable'] }, 'A A true'],
  [{ extraSession: ['PASS'] }, 'S A true'],
  [{ fresh: ['PASS'], extraSession: ['FAIL'] }, 'S A true'],
  [{ fresh: ['WARN'], session: ['WARN'], machine: ['not-adjudicated'] }, 'B B false'],
  [{ fresh: ['PASS'], session: ['PASS'], extraFresh: ['FAIL'] }, 'A A true'],
  [{}, 'S S true'],
  [{ extraFresh: ['FAIL'], fresh: ['not-applicable'] }, 'S S true'],
];

export const cases: { input: Input; expected?: string }[] =
  anchors.map(([fields, expected]) => ({ input: { ...empty, ...fields }, expected }));

for (let fails = 0; fails <= 3; fails++) {
  for (let warns = 0; warns <= 3; warns++) {
    for (let warnings = 0; warnings <= 3; warnings++) {
      for (const result of ['PASS', 'not-applicable', 'not-adjudicated', 'WARN', 'FAIL'] as const) {
        for (const source of ['fresh', 'session', 'extraFresh', 'extraSession'] as const) {
          const machine = [...Array<Result>(fails).fill('FAIL'), ...Array<Result>(warns).fill('WARN')];
          cases.push({ input: { ...empty, machine, warnings, [source]: [result] } });
        }
      }
    }
  }
}
