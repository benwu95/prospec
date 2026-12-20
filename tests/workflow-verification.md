# Which workflow checks to run

Keep the Vitest regressions and bounded fast-check sample in ordinary CI.
Run Lean when changing grading and TLC when changing admission or routing.
Run fault experiments locally. This decision adds **zero required CI jobs**.
The [costs and withdrawal criteria](#costs-and-withdrawal-criteria) explain when to revisit it.

The unit of comparison is one reproduced fault at one observable boundary.
A tool gets credit for failing on that behavior with a passing control.
Setup errors, timeouts, unrelated failures and unsupported inputs earn no credit.
A model can expose a policy error even if it cannot observe a TypeScript edit.
Never pool model states, differential rows, generated operations and CLI starts.

## When to extend coverage

**Plan** each method independently, even when both apply. Add tasks for missing coverage and keep applicable Vitest regressions.

| Method | Trigger | Decision |
|---|---|---|
| Lean | Grade inputs, thresholds, precedence, caps or advancement eligibility | Compare the Lean inputs with the TypeScript call. If they cannot represent the change or distinguish old and new results, extend the model, hand-scored boundaries and replay. Update proofs when a universal guarantee changes. |
| TLA+ | Admission, routing, retries, evidence invalidation, archive or cross-item ordering | Check whether TLC can reach the new behavior and reject a wrong move. For a missing state, transition or property, add the smallest bounded model or extension with a reachability probe and a fault counterexample. |
| Neither | Fully covered behavior, copy edits or behavior-preserving refactors | Cite the existing case or give the reason each method is inapplicable. |

**Review** the actual diff against the plan. Label each check added, reused, inapplicable or unexecuted and explain why.
A rerun alone counts as reuse. Map model actions to implementation tests.
**Verify** with commands, versions, normal results, counterexamples and corresponding Vitest cases.
If a tool is unavailable, mark the check unexecuted, explain how to reproduce it and never report a pass.

- **#529** — extend Lean. The old replay omitted `lateCaptureAdvisory`. The [paired replay](lean-grade/README.md#paired-replay) now distinguishes a missing cap. No routing change is needed to expose this grade difference.
- **#531** — extend TLA+. The previous model tracked a single change and could not express a conflict between two changes. [Batch publication](workflow-model/README.md#batch-publication) checks this interaction. Grading stays unchanged.
- **Copy only** — extend neither method when inputs, decisions and transitions are unchanged. Keep relevant document contracts.

## Historical CLI failures

[Issue 476](https://github.com/benwu95/prospec/issues/476) changed both production and the
[diagnostic assertions](e2e/cli-workflow-diagnostics.test.ts). Read each triplet as
**caught before / passed after / caught on reintroduction**, each over one eligible
start. B, F and R below use the old revision, the fix and the old production tree
with the fixed tests respectively. B logged the discrepancy without enforcing refusal.
F required refusal, unchanged metadata and route, and no move. R restores the whole
old implementation, so it tests regression sensitivity without isolating a causal line.

| Diagnostic and start | B persisted effect | Vitest B/F/R | Seed 549 B/F/R |
|---|---|---|---|
| plan from plan | tasks without plan verdict | 0/1 · 1/1 · 1/1 | — |
| tasks from tasks | implemented without tasks verdict | 0/1 · 1/1 · 1/1 | — |
| early from story | verified A despite exit 1 | 0/1 · 1/1 · 1/1 | — |
| early from plan | verified A despite exit 1 | 0/1 · 1/1 · 1/1 | 0/1 · 1/1 · 1/1 |
| early from tasks | verified A despite exit 1 | 0/1 · 1/1 · 1/1 | — |
| review from implemented | unearned review stamp | 0/1 · 1/1 · 1/1 | — |
| composed from verified | log C superseded A in routing | 0/1 · 1/1 · 1/1 | — |
| incomplete from verified | flag archived after real C | 0/1 · 1/1 · 1/1 | — |
| archive from verified | archived during pending escalation | 0/1 · 1/1 · 1/1 | — |
| missing from plan | implemented without tasks | 0/1 · 1/1 · 1/1 | 0/1 · 1/1 · 1/1 |
| scale from plan | quick then tasks after removing files | 0/1 · 1/1 · 1/1 | 0/1 · 1/1 · 1/1 |
| pending from tasks | implemented during pending escalation | 0/1 · 1/1 · 1/1 | 0/1 · 1/1 · 1/1 |
| backfill from story | implemented without promotion | 0/1 · 1/1 · 1/1 | — |

Vitest observed 13/13 in B, enforced 0/13, passed 13/13 in F and caught 13/13 in R.
Both native suites passed 19/19. R failed 14/19 including the seed test and passed
the other five, including normal A archive and A → C refusal. Ten individual failures
were unexpected exit 0 and three were metadata changes despite exit 1.
[Original commands and exceptions](workflow-invariants.md#pre-fix-cli-observations)
distinguish 13 starts from 11 reports.

The fast-check seed uses the same assertions. Dashes are outside its four-command
alphabet. It observed 4/4 in B, enforced 0/4 and passed 4/4 in F. In R it stopped
at early-plan (1/1 reached). The table uses **isolated** replays for all four
(4/4 caught). None adds an independent oracle. Lean and TLC are N/A for every
B/F/R cell. Neither runs those CLI writers. Lean sees only grading inputs and
[TLC abstracts selected guards](workflow-model/README.md#model-boundary).

### Reproduce the history

Use Bash or Zsh, Git and the installed root dependencies (`pnpm install --frozen-lockfile`).
Start at the repository root with all three commits available. Work only in fresh exports.
The fixture prints `unversioned snapshot` there. Attribute each run by export revision.

```sh
root=$PWD
work=$(mktemp -d)
export_case() {
  mkdir "$work/$1" &&
  git archive "$2" src | tar xf - -C "$work/$1" &&
  git archive "$3" tests scripts package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json vitest.config.ts |
    tar xf - -C "$work/$1"
}
export_case B 812258cf 812258cf
export_case F 74079a6f 74079a6f
export_case R 812258cf 74079a6f
export_case current c84c5ca0 c84c5ca0
for tree in B F R; do
  (cd "$work/$tree" && ln -s "$root/node_modules" node_modules &&
    node node_modules/vitest/vitest.mjs run tests/e2e/cli-workflow-diagnostics.test.ts)
done
```

For the isolated seed check, in each exported diagnostic replace the final
`it` with `it.each(['early-plan','pending','scale','missing'])('isolated pre-fix %s', async key => {`.
Pass `[...commands!].filter(c => c.toString() === key)` as the second
`asyncModelRun` argument and compare `executed` to `[key]` instead of comparing
sorted lists. Rerun the file with `-t 'isolated pre-fix'`. Check each failure as above.

## A new C at two boundaries

Common production and experiment revision `c84c5ca0`. A qualifying A is followed
by a fresh Constitution FAIL. At grading, C must be ineligible. At verified,
a single C below the retry limit with no other blockers must route to verify.
A alone permits archive. The C route and actual archive refusal are separate checks.

### TypeScript mutations

Each entry gives **original passed → fault caught**. Use the existing Vitest
normal archive pair as the baseline. Count the regrade once and require the
A-only control to keep passing under each mutation.

| Single production edit and witness | Vitest CLI | fast-check seed 487 | Lean differential | TLC |
|---|---|---|---|---|
| [Grade](helpers/grading-mutant.ts) gives A for 1–2 FAILs. C becomes A. | 1/1 → 1/1 | 1/1 → 1/1 | 1/1 → 1/1 | N/A, grade is input |
| [Disable reverify-below-bar](helpers/workflow-mutants.config.ts). After A then C, verify becomes archive. | 1/1 → 1/1 | 1/1 → 1/1 | N/A, no route | N/A, no TS execution |

In the CLI a grading failure interrupts the probe before archive. The routing
fault reaches the route assertion. The generated service trace shrank to
`grant → accept → regrade` for both. Only the assessment and the A → C
suffix are shared. The CLI uses Git, the generated test uses memfs and synthetic
grant history. Its router receives the latest grade directly.

```sh
cd "$work/current"
pnpm install --frozen-lockfile --ignore-scripts
node --import tsx tests/helpers/compare-workflow.ts
for mutation in original grading routing; do
  WORKFLOW_MUTANT=$mutation node node_modules/vitest/vitest.mjs run \
    --config tests/helpers/workflow-mutants.config.ts \
    tests/e2e/cli-workflow-diagnostics.test.ts -t 'normal archive'
  WORKFLOW_MUTANT=$mutation WORKFLOW_SEED=487 WORKFLOW_PATH='23:2' WORKFLOW_REPLAY='ADBAD:V' \
    node node_modules/vitest/vitest.mjs run --config tests/helpers/workflow-mutants.config.ts \
    tests/unit/services/verify-record.service.test.ts -t 'executes every operation'
done
```

Expect two original runs to pass and each mutant invocation to fail with
`Applied workflow mutant` and the specific mismatch above. The broader
[comparison](workflow-invariants.md#targeted-mutation-comparison) produced 0, 14, 1, 2
failures of 183 existing tests and 0, 1, 1, 1 of one generated property
(original, grading, routing, duplicate consumption). There were 0/8 timeouts and 0/8 invalid runs. The existing routing grid failed first at knowledge-update.
Use the CLI pair above for the matched archive witness.

To check input identity, capture `dimensions` and `warnings` immediately before
`computeGrade` in the exported [service](../src/services/verify-record.service.ts)
on the Constitution FAIL in each original run. Use a temporary file for CLI capture.
Both runs project to the same [Lean input](lean-grade/README.md#what-the-checks-establish)
including one narrative. The CLI also records a delta baseline revision, unused by grading.
Revert instrumentation in the export. Run the [pinned Lean experiment](lean-grade/README.md#reproduce)
with `--mutant` unchanged, then prepend this row to `anchors` in [corpus.ts](lean-grade/corpus.ts)
and repeat to inspect this witness first.

```ts
[{ machine: ['PASS', 'PASS', 'PASS'], fresh: ['not-adjudicated', 'FAIL', 'not-applicable'], warnings: 1 }, 'C C false'],
```

Differences were 0/1,296 original and 643/1,296 mutant, then 0/1,297 and
644/1,297 with the shared input (`C C false` vs `A A true`). Only the finite
differential detects the TypeScript edit. The proof still passes.

### Model mutations

Vitest and fast-check do not load either model. Lean omits routing and TLC omits scoring. Use separate fresh copies with the same pinned tools.

| Model-only change | Original passed → fault caught | Counterexample |
|---|---|---|
| Lean [classify](lean-grade/Grade.lean) maps 1–2 failures to A | 1/1 → 1/1 | `failureExcludesTop` leaves unsolved goals at counts 1 and 2, including the single FAIL above |
| TLC [Stale.cfg](workflow-model/Stale.cfg) reads A for a new C | 1/1 → 1/1 | `LatestWins` violated at state 9, verified, A → C, all evidence current, no pending event |

In `tests/lean-grade` replace the C arm's result once and run `lake env lean Grade.lean`.
Inspect the failing theorem and counts. For TLC follow the [bounded search](workflow-model/README.md#reproduce)
and its stale control (exit 12, 1,599 distinct states, 310 ms). The normal search completed
2,920 distinct states, 8,080 generated, empty queue, no violation or deadlock. To see
the matching normal witness run
`check_workflow_model -inv '~(s.metadata /\ s.grade = "C" /\ s.previous = "A" /\ AllCurrent /\ Route = "verify")'`.
This inverted probe should fail at state 9. The stale read and disabling the whole
retry rule agree on the bad recommendation here. They differ outside this input.
Neither the bounded search nor the Lean proofs establish TypeScript correctness.

### Which historical guards can TLC exercise?

As a separate sensitivity check, make each edit below once to a fresh
[Workflow.tla](workflow-model/Workflow.tla), leaving Workflow.cfg and the
invariants unchanged. Each unedited guard passed in the complete search.
Require exit 12 on the named invariant. These are guard-level witnesses only.
Review stamping, composed logs, scale changes and backfill have no matching action.

| Model mutation | Caught / applied | First violation |
|---|---|---|
| In CanAdvance remove the passed requirement separately for tasks and implemented | 2/2 | StationGates at plan and tasks without verdict |
| Extend CanVerify to story, plan or tasks separately | 3/3 | StationGates at each early station, before a write |
| Replace the implemented condition with status = plan | 1/1 | StationGates at plan |
| Remove the pending check in CanAdvance | 1/1 | StationGates at pending tasks with a verdict, unlike the historical no-verdict fixture |
| Let allowIncomplete bypass the low-grade check in CanArchive | 1/1 | GradeGate on legacy B, outside the historical A → C input |
| In CanArchive require no pending event only when allowIncomplete is true | 1/1 | EscalationGate on pending S, outside the historical A input |

## Costs and withdrawal criteria

Apple M4 Pro, 12 cores, 24 GiB, macOS 27.2.1 arm64, Node 24.20.0,
pnpm 11.3.0, Vitest 4.0.18, fast-check 4.11.0. One fresh export install
with `pnpm install --offline --frozen-lockfile --ignore-scripts` took 7.10 s
(431 packages reused, zero downloaded). Vitest and fast-check share it.
The [Lean 4.24.0 setup](lean-grade/README.md#reference-run) took 18.897 s and
the [TLC v1.8.0 JAR setup](workflow-model/README.md#reference-run) 1.224 s
in their original trials. TLC build 308bdb6 used preinstalled Java 21.0.13.1.
Base runtime setup and network time for pnpm dependencies are unmeasured.

Time each command twice in order, with no mutations. Cold means the first
invocation of that selection in this export. Warm is the immediate repeat.
Fresh processes each time, empty initial Lake build cache, separate TLC directories.
Vitest selections share dependencies and may share caches. OS caches and system
load were uncontrolled. These are single local wall times, including startup.
They give a CI cost proxy only, excluding runner setup, queue and coverage overhead.

| Selection from export root | Cold ms | Warm ms |
|---|---:|---:|
| `node node_modules/vitest/vitest.mjs run tests/unit/lib/verify-grade.test.ts` | 1,755 | 277 |
| Same Vitest command on `tests/unit/services/verify-record.service.test.ts -t 'executes every operation'`, default seed, no replay path | 854 | 802 |
| `node --import tsx tests/lean-grade/run.ts` | 2,927 | 803 |
| `check_workflow_model` in a fresh TLC directory | 504 | 425 |

### Trial change in disposable copies

Change `GRADE_C_FAIL_CEILING` in [verify-grade.ts](../src/lib/verify-grade.ts)
from 2 to 0. Now one or two failures give D. Rerun the exact selections above
before and after these edits. Times in ms use Python `time.perf_counter()` around
each process and each batch of literal replacements with match-count assertions.
Shared production edit 0.191 ms. Maintenance totals sum the failing check,
scripted edits and successful recheck, rounded to ms. They measure feedback time.
Human analysis, writing the replacement script and a full migration are excluded.

| Method | Stale expectation | Maintenance edits | Recheck | Total ms |
|---|---|---|---|---:|
| Vitest | 8/27 failed in 264 ms | In verify-grade.test.ts replace five `toBe('C')` expectations with D, expect ceiling 0 and rename the threshold test (0.467 ms) | 27/27 in 265 ms | 529 |
| fast-check | 1/1 failed in 787 ms | In [workflow-sequences.ts](helpers/workflow-sequences.ts) change both C literals to D and in [verify-record.service.test.ts](unit/services/verify-record.service.test.ts) change all three inside `exercise` (0.730 ms) | 1/1 in 764 ms, one regrade executed | 1,552 |
| Lean | 643/1,296 differences in 757 ms | Change the C result of `classify` to D and the three C anchor triples to `D D false` in corpus.ts (0.256 ms) | 3/3 proofs, 0/1,296 differences in 1,418 ms | 2,175 |
| TLC | N/A, accepts D as input | Zero files. Query D directly | State 9 with A then D, verify and both archive modes blocked | 385 |

For TLC use the previous inverted probe with D replacing C and append `/\ NoAdmission`
inside the negation. Exit 12 on that exact witness is a successful reachability check.
It cannot catch a stale grading rule. The service test derives its FAIL input,
streak and route expectation from the grade. Updating only the model can silently
change the requested assessment. Inspect the captured FAIL again. A real rollout
would also need CLI expectations, the C → A mutation, Skill guidance and specs
reviewed together. The measured slices leave those untouched.

### Decision by method

| Method | Use and cost | What would change the decision |
|---|---|---|
| Vitest | Keep required in [CI](../.github/workflows/ci.yml). Direct effect checks caught 13/13 regressions. The focused grade selection costs 277 ms warm. | Consolidate a case only after a replacement catches its isolated fault and preserves its controls, observable effects and coverage. |
| fast-check | Keep the bounded CI sample for command interactions and shrinking. It costs 802 ms warm and detected no extra fault in the three-edit comparison. Keep larger searches local. | If a fixed seed stops exercising an operation, the trace fails to replay or the sample exceeds its 30 s timeout, keep deterministic traces and move sampling off the required path pending repair. |
| Lean | Use [manual CI](../.github/workflows/lean-grade.yml) on grade edits. Pay setup plus proof and replay only then. Universal model checks complement the finite bridge. | Suspend reliance if holes or extra axioms pass, the bridge diverges or the known fault survives. Require restored controls before reuse. |
| TLC | Local on demand for route, archive and retry changes. No CI job. It reaches interference and waiting states beyond the command sample. | Suspend the model if scope changes invalidate its mapping, a required witness disappears or the search exceeds 120 s. Reestablish bounds and controls first. |
| Mutation score | Exclude as a deletion or merge criterion. The [Stryker setup](../stryker.config.json) is opt-in. Run targeted controls locally (15.499 s for eight comparison processes). | Reconsider only with separate timeout, equivalent-mutant and infrastructure accounting plus new behavioral detections. |

Retain I/O checks for failed evidence writes, idempotent repair and one grant consumption.
Keep the CLI inventory, status and metadata effects, A success and C refusal with and
without the flag. Retain rendered [Skill contracts](contract/skill-format.test.ts)
and [deployed instruction checks](integration/workflow-mandatory-closure.test.ts).
Keep the generated unauthorized and replay sequences, Lean threshold and extra-judgment
anchors and TLC stale-read, expired evidence, legacy waiver, escalation and progress
controls. Preserve [TDD and ≥80% coverage](../prospec/CONSTITUTION.md), all test layers
and release isolation. No downstream installation or model configuration is required.
