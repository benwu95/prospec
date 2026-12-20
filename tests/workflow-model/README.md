# Checking workflow admission with TLC

[Batch](#batch-publication) checks cross-item decisions. Workflow explores a single standard change and separates
the router's advice from the effects of direct CLI calls. Only the model uses Java.
The CLI, release, generated projects, Vitest and CI require no model tools.

## Reproduce

Use Java 21, curl, shasum and GNU timeout. Run from the repository root in a
shell with those commands on PATH. The [v1.8.0 release](https://github.com/tlaplus/tlaplus/releases/tag/v1.8.0)
provides [the JAR and its SHA-256](https://api.github.com/repos/tlaplus/tlaplus/releases/tags/v1.8.0).
Work in a temporary directory to isolate TLC's state files.

```sh
work=$(mktemp -d) &&
cp tests/workflow-model/{Workflow.tla,Workflow.cfg,Stale.cfg,Batch.tla,Batch.cfg,SkipConflict.cfg,SkipRecheck.cfg} "$work/" &&
cd "$work" &&
curl -fsSL https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar -o tla2tools.jar &&
echo 'f2f243b0a8207e164e7291ef14d0c1fae7be9c7ff00f3b613a72fc407ac4e22a  tla2tools.jar' | shasum -a 256 -c -
```

Proceed only on checksum success. [TLC](https://lamport.azurewebsites.net/tla/tools.html)
should finish the default breadth-first search with exit 0, an empty queue,
no errors and a completed temporal check. Keep deadlock checking enabled.

```sh
check_workflow_model() {
  timeout 120 java -XX:+UseParallelGC -Xmx512m -cp tla2tools.jar tlc2.TLC \
    -workers 1 -fp 0 -seed 489 -noGenerateSpecTE "$@" Workflow
}
time check_workflow_model
```

Run these optional local controls individually. Each should exit 12.
For `-inv`, require a violation of the added invariant and inspect the final
state for its negation. For [Stale.cfg](Stale.cfg), require the `LatestWins`
violation and trace below. A timeout, parse failure or different violation
invalidates the experiment.

```sh
check_workflow_model -inv 's.endState # "normal"'
check_workflow_model -inv '~(s.endState = "waiting" /\ s.failures = 2 /\ s.metadata)'
check_workflow_model -inv '~(s.endState = "waived" /\ s.grade = "none")'
check_workflow_model -inv '~(Route = "archive" /\ s.grade = "A" /\ "review" \notin s.valid /\ s.metadata)'
check_workflow_model -inv '~(s.pending /\ s.grade = "A" /\ s.metadata)'
check_workflow_model -inv '~(s.status = "story" /\ s.tried = {"S", "A"})'
check_workflow_model -config Stale.cfg
```

## Batch publication

Run [Batch.tla](Batch.tla) in the same temporary directory with the verified JAR.
Run each probe separately. Only the normal run should exit 0. Each other run
must exit 12 with the specified invariant and trace. A different error is inconclusive.

```sh
check_batch() {
  timeout 120 java -XX:+UseParallelGC -Xmx512m -cp tla2tools.jar tlc2.TLC \
    -workers 1 -fp 0 -seed 489 -noGenerateSpecTE "$@" Batch
}
check_batch
check_batch -inv 'results # <<"held", "held">>'
check_batch -inv '~IndependentPublished'
check_batch -inv '~RedirectHeld'
check_batch -config SkipConflict.cfg
check_batch -config SkipRecheck.cfg
```

`Init` represents preflight inside one named invocation. Each item has one REQ.
A previous dry run grants no permission. `Process` decides the next item in order,
checking overlap against the entire original assignment and comparing the live
target to the snapshot. `Redirect` may change the second target after the first
publication. It represents a change before the next check, abstracting away
the precise instant of the edit. Only terminal states loop. The model checks
safety and reachable outcomes with other gates satisfied. It omits filesystem
races, evidence invalidation, shared sync and unbounded progress.

On macOS 27.3 arm64 with Java 21.0.13.1 and TLC v1.8.0 (308bdb6), Batch
generated 12 states, 9 distinct, with an empty queue and no errors (0.26 s).
Workflow still generated 8,080 states, 2,920 distinct. Its six reachability
probes and stale-read control reproduced their witnesses.

| Batch probe | Observed trace | Corresponding Vitest behavior |
|---|---|---|
| First inverted invariant | Targets 1,1,2 hold both conflicting items | `holds every source` checks all parties |
| Inverted IndependentPublished | Held, held, published | `continues independent work` also checks a later sync failure |
| Inverted RedirectHeld | Targets 1,2 become 1,1. Published, held | `retains the original targets` checks refusal and file preservation |
| SkipConflict | NoConflict fails at state 2 when the first conflicting item publishes | The overlap case requires no publication |
| SkipRecheck | NoChangedTarget fails at state 4 when the redirected item also publishes | The redirect case requires only the first publication |

The first three probes witness reachable states. The last two inject faults
only into the model. Check actual effects against the [service tests](../unit/services/archive-dry-run.service.test.ts)
from the repo root with `node node_modules/vitest/vitest.mjs run tests/unit/services/archive-dry-run.service.test.ts`.

## Model boundary

[Workflow.tla](Workflow.tla) stores one record `s`. `Start` begins at story
with no verdicts, grades, pending events or evidence. The other root is a
synthetic verified record with all five evidence checks current, missing
metadata fields and no known grade. Both start active and open to interference.

| Fields | Meaning and production counterpart |
|---|---|
| `status`, `passed`, `signed` | Last completed status, current planning station's PASS/WARN and plan sign-off. Missing and failing verdicts both hold. The model enables the route-only [plan pause](../../src/lib/status-router.ts). [Direct advancement](../../src/lib/workflow-admission.ts) can enter tasks on a passing plan even while routing waits. |
| `tried` | Observer for direct [verify record](../../src/services/verify-record.service.ts) calls before implementation. Supply a qualifying result with other prerequisites abstracted away. A refused S or A changes only this set, once per grade per station. |
| `valid` | Passing tasks, tests, review, delta and Knowledge checks. Implementation starts with tasks, tests and Knowledge. Refresh represents a successful review merge, stamps and any other necessary repairs. An edit removes one fact at a time in verified, allowing any subset to expire. |
| `grade`, `previous` | Latest accepted grade and its predecessor. Verification on current inputs can return any grade. S/A promotes, B/C/D preserves status. The [router](../../src/lib/status-router.ts) may still suggest archive with stale review. It checks low grades before Knowledge at verified. |
| `failures`, `pending` | Consecutive low grades trigger an event at `workflow.max_station_retries = 2` (project [default](../../src/types/config.ts) 3). Synthetic pending events also isolate the tasks and high-grade archive gates. Human handling collapses authorization and successful retry into one action, or ends in waiting. |
| `metadata` | Required fields present. [Completeness](../../src/lib/drift-sources.ts) at verified additionally expects a passing grade here. The [entry gate](../../src/lib/archive-gate.ts) skips completeness when requested without testing record age. [Archive](../../src/services/archive.service.ts) independently checks verified status, pending events and known low grades. |
| `endState` | Active, human waiting, normal archive or archive with the flag (`waived`). Terminal states retain the last inputs, including pre-archive status, to check actual admission. |
| `stable` | After stabilization, new faults, edits and discretionary retries cease. Successful tool steps remain available. |

[Workflow.cfg](Workflow.cfg) checks safety at every reachable state and guards
status transitions with `ForwardOnly`. Only terminal states have an explicit
self-loop. `Progress` requires eventual archive or a wait at plan sign-off or
escalation. Weak fairness of `Stabilize` and `Advance` means that a continuously
enabled stabilization or successful step eventually runs. This assumes eventual
repair and tool availability, including use of the metadata exemption if needed.
It does not require a human to grant approval. Infinite interference or a stalled
scheduler can defeat progress without those assumptions.

The model assumes a ready premise, a configured test command, applicable artifacts,
valid report inputs and successful publication after admission. It omits other
scales, version changes during planning, malformed files, concurrent I/O,
partial writes, grant identity, replay bookkeeping, grading internals, detailed
routing reasons and errors. It overapproximates evidence combinations and samples
verification only on fully refreshed inputs after implementation. A bounded search
can miss fingerprint collisions and cannot prove TypeScript equivalence.

## Reference run

On macOS 27.2.1 arm64, Homebrew Java 21.0.13.1 and TLC build 308bdb6, one
download, checksum and help display took 1.224 s. Timings below include a new
JVM per run. Cold and warm refer to the first and immediate repeat of this
configuration in fresh directories. OS caches were not flushed. Each is a
single wall-clock observation.

| Run | Distinct states | Time | Result |
|---|---:|---:|---|
| Complete, cold | 2,920 | 412 ms | 8,080 generated, depth 15, no violation or deadlock |
| Complete, warm | 2,920 | 411 ms | Same counts and outcome |
| Normal archive probe | 1,579 | 374 ms | S, normal archive at state 9 |
| Waiting probe | 1,782 | 392 ms | B then B, pending and waiting at state 10 |
| Legacy probe | 7 | 259 ms | Flag permits missing grade at state 2 |
| Stale review probe | 1,603 | 381 ms | A, archive suggested but admission blocked |
| Pending probe | 1,606 | 384 ms | A with current evidence, pending event blocks admission |
| Stale read fault | 1,599 | 299 ms | LatestWins violation at state 9 |

Probe searches stop at the first witness. Substituting plan and tasks for story
in the direct probe reached both refused grades at all three stations.
In separate temporary copies, removing the evidence, escalation, low-grade,
completeness or early verification check violated the respective invariant.
Deleting `WF_s(Advance)` produced a temporal violation with stuttering at verified.

## Counterexample and TypeScript replay

The fault changes only the route's grade read for complete fields and A followed
by C. The trace goes from story through plan, passing plan report, direct tasks,
passing tasks report, implemented, review, A and C. State 9 has
`status = "verified"`, `previous = "A"`, `grade = "C"`, all current evidence
and no pending event. The stale read suggests archive. Direct archive still
rejects C. The correct model recommends verify.

From the repository root with dependencies installed, replay the final operations
using the existing [CLI cases](../e2e/cli-workflow-diagnostics.test.ts).

```sh
pnpm exec vitest run tests/e2e/cli-workflow-diagnostics.test.ts \
  -t 'normal archive|isolated pre-fix|incomplete from verified|archive from verified|early from'
```

The [fixture](../e2e/helpers/workflow-diagnostics.ts) seeds implemented with
the pause disabled, records evidence, runs verify record for A, then changes
the Constitution dimension to FAIL for C. It checks the common suffix only.
With A alone, archive moves the change. With A then C, the TypeScript router
reads C and recommends verify. Normal archive exits 1 without moving or changing
metadata. The separate `--allow-incomplete` case exposes the historical write bug.

### Historical observations

Node 24.20.0, Vitest 4.0.18, fast-check 4.11.0. Export each revision with
`git archive <rev> src tests package.json tsconfig.json vitest.config.ts`
into a separate temporary directory under the installed repository, then run
the filter above using the repository's Vitest binary from each export.
The Git-less exports print `unversioned snapshot`. Attribute results to the
exported commit. The selected 8/8 passed on both revisions and at `2d418202`.
The old suite recorded observations, the new one asserts refusal. Compare the
effects directly. Both versions passed the normal A and A then C controls.

| [Seed 549](../workflow-invariants.md#pre-fix-replay-for-476) | Before 812258cf | After 74079a6f | Model scope |
|---|---|---|---|
| early-plan | Exit 1 but persisted verified and A | Exit 1, retained plan | Early verify refusal |
| pending | Entered implemented | Retained tasks | Pending blocks direct advancement |
| scale | Switched to quick then entered tasks | Both commands refused, retained standard plan | Scale switching excluded |
| missing | Entered implemented without tasks | Retained plan | Required predecessor |

The other early probes from story and tasks showed the same persisted A before
the fix and no metadata change after it. Archive with the flag after C and
normal archive during pending escalation both moved the change before the fix.
Both refused and preserved metadata afterward.

## Merge evidence

Run the same pinned TLC setup in a scratch directory with MergeEvidence.tla,
MergeEvidence.cfg and SkipMerge.cfg. Use the same JVM flags and TLC options
(`-workers 1 -fp 0 -seed 489 -noGenerateSpecTE`) with these trailing arguments.

| Arguments | Expected result |
| --- | --- |
| `MergeEvidence` | Safe holds in 40 distinct states |
| `-inv '~Reused' MergeEvidence` | Witness reaches reuse with all four predicates true |
| `-config SkipMerge.cfg MergeEvidence` | Safe fails with atMerge false even though live is true |

Each instance models one kind for one named item. Preview grants no authority.
A live edit can intervene before admission. Git and digest comparisons are
abstract predicates exercised by `tests/integration/merged-evidence.test.ts`.
Off-mainline and rewritten histories test linked, conflict followed by
restoration tests atMerge, later edits test live, and stale attempts,
scoped runs and missing proofs test eligible. Immediate and delayed merges
exercise the witness. The model does not establish Git correctness or atomicity.

### Historical read cost

The model abstracts I/O. Measure it separately on the intended repository.
Run the following from the project root with `node --import tsx --input-type=module`.
Choose a representative committed tree and module glob. Each item opens two
isolated indexes per assessment when both proofs have the same basis.
Record the entry count, selected files and elapsed time for one and eleven
items. This measures tree materialization and blob reads only. End-to-end
timing must include history checks, live capture and repeated assessments
during preflight and transfer.

```js
import { withHistoricalTree } from './src/lib/git-tree-inputs.ts';
import { execFileSync } from 'node:child_process';

const oid = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
for (const count of [1, 11]) {
  const start = performance.now();
  let size, selected;
  for (let i = 0; i < 2 * count; i++) {
    withHistoricalTree(process.cwd(), oid, tree => {
      const files = tree.glob([':(glob)src/lib/**/*.ts']);
      tree.prefetch(files);
      size = tree.entries.size;
      selected = files.length;
    });
  }
  console.log({ count, size, selected, ms: Math.round(performance.now() - start) });
}
```

## Standalone Backfill drafts

Copy Backfill.tla, Backfill.cfg, SkipReview.cfg and AcceptBroken.cfg to the
scratch directory from Reproduce. Use the same verified JAR and JVM settings.

```sh
check_backfill() {
  timeout 120 java -XX:+UseParallelGC -Xmx512m -cp tla2tools.jar tlc2.TLC \
    -workers 1 -fp 0 -seed 489 -noGenerateSpecTE "$@" Backfill
}
check_backfill
check_backfill -inv 'phase # "implemented"'
check_backfill -config SkipReview.cfg
check_backfill -config AcceptBroken.cfg
```

The default run closes 11 distinct states (exit 0). The other three runs
must exit 12, respectively reaching implemented, violating Reviewed on an
unmarked but unconfirmed draft, and violating ValidRoute on a broken input.
Inspect corresponds to tests/integration/status.test.ts. Confirm models an
external review of content and slug that resolves any markers. The CLI can
check markers and explicit intent, but cannot attest that review occurred.
Start and Finish correspond to tests/e2e/backfill-promotion.test.ts. The
model abstracts file publication and the existing implementation gates.
