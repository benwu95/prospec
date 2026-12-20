import type { QualityDimension } from '../../src/types/change.js';

type Result = QualityDimension['result'];
export interface Input {
  machine: Result[];
  fresh: Result[];
  session: Result[];
  extraFresh: Result[];
  extraSession: Result[];
  warnings: number;
  lateCaptureAdvisory: boolean;
}

const empty: Input = {
  machine: [], fresh: [], session: [], extraFresh: [], extraSession: [], warnings: 0, lateCaptureAdvisory: false,
};

const anchors: [Partial<Input>, string, string?][] = [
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
  [{ extraSession: ['PASS'] }, 'S A true', 'A A true'],
  [{ fresh: ['PASS'], extraSession: ['FAIL'] }, 'S A true', 'A A true'],
  [{ fresh: ['WARN'], session: ['WARN'], machine: ['not-adjudicated'] }, 'B B false'],
  [{ fresh: ['PASS'], session: ['PASS'], extraFresh: ['FAIL'] }, 'A A true'],
  [{}, 'S S true', 'A A true'],
  [{ extraFresh: ['FAIL'], fresh: ['not-applicable'] }, 'S S true', 'A A true'],
];

export const cases: { input: Input; expected?: string }[] = [];

function pair(fields: Partial<Input>, expected?: string, capped = expected) {
  cases.push(
    { input: { ...empty, ...fields }, expected },
    { input: { ...empty, ...fields, lateCaptureAdvisory: true }, expected: capped },
  );
}

for (const anchor of anchors) pair(...anchor);

for (let fails = 0; fails <= 3; fails++) {
  for (let warns = 0; warns <= 3; warns++) {
    for (let warnings = 0; warnings <= 3; warnings++) {
      for (const result of ['PASS', 'not-applicable', 'not-adjudicated', 'WARN', 'FAIL'] as const) {
        for (const source of ['fresh', 'session', 'extraFresh', 'extraSession'] as const) {
          const machine = [...Array<Result>(fails).fill('FAIL'), ...Array<Result>(warns).fill('WARN')];
          pair({ machine, warnings, [source]: [result] });
        }
      }
    }
  }
}
