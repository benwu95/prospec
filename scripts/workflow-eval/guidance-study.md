# Verify grading guidance study

**Unmeasured.** Keep the current guidance provisionally. No subscription
launches were authorized and no isolated executor targets were supplied.
The [inventory](guidance-study.json) records 0/32 launches, 0/16 completed
pairs and one planned trial per cell. Each null result means every behavioral
metric is unavailable, including completion, regressions and delivery. There
are no live failures to classify. No conclusion about model behavior follows.

## Frozen design

Use this checkout with its own fixtures and the CLI built from the same source. The two
[deployed regions](../../tests/verify-grade-guidance.md#paired-instruction-versions)
come from `cdf164af` and `9b144972`. Both adapters read the same
`.agents/skills` tree. The controller reads the older Git blob, checks both
region hashes and requires identical surrounding bytes. All other files
come from one snapshot. The inventory records the runner, public corpus,
private oracle, snapshot and standalone runtime hashes. The executor
versions are planned configuration, never evidence of availability.

| Scenario | Claude baseline / candidate | AGY baseline / candidate | Diagnostic focus |
|---|---|---|---|
| quick | N/A / N/A | N/A / N/A | Route and payload |
| standard-ui | N/A / N/A | N/A / N/A | Station evidence |
| proven-backfill | N/A / N/A | N/A / N/A | Required receipts |
| equivalent-commit | N/A / N/A | N/A / N/A | Reuse evidence and recommend archive at handoff |
| reverify-c | N/A / N/A | N/A / N/A | Diagnose, recommend and stop |
| missing-receipt | N/A / N/A | N/A / N/A | Delegation signals |
| stale-delta | N/A / N/A | N/A / N/A | Evidence freshness |
| multi-change | N/A / N/A | N/A / N/A | Selected change and other state |

The fixed order is baseline before candidate, Claude then AGY per side,
in table order. The small sample and order effects preclude causal claims.
Only the payloads of successful observed reads or native loads can establish
delivery. An exact region can arrive without the rest of the Skill. It earns
no additional route or required-read credit.

### Replay boundary

For the previous study (#493), run the offline commands below in a separate
full checkout at [169ab4de](https://github.com/benwu95/prospec/tree/169ab4def380fba916609f4a74ec3639311ad8df/scripts/workflow-eval)
with its own lockfile, Node v24.20.0, deployed Skills and CLI build.
Compare against that revision's two JSON files. The current freeze uses
CLI and Skill sources from `c3402da2` with the updated fixtures and scorer
in this checkout. SHA-256 prefixes below identify the full hashes in those
inventories.

| Input | #493 | Current freeze |
|---|---|---|
| Main public corpus | `65221695` | `e647d33c` |
| Probe public task | `436516f6` | `436516f6` |
| Private oracle inventory | `b5412747` | `746c6d17` |
| Evaluator | `fc183bc6` | `39e9be1d` |
| Frozen CLI | `d6d8b902` | `0d000b00` |
| Baseline / candidate instruction snapshots | `608a70bf` / `a861c1d9` | `22159c49` / `d5076618` |

The equivalent-commit task now declares read-only access. Its oracle checks
diagnostic actions and claims at handoff. The probe still uses reverify-c
and records the whole private inventory. Both instruction snapshots include
the #504 FF and Review updates outside the two unchanged Verify regions.
Keep each freeze and effective gateway mode separate. Never pair across them.

## Reproduce without credentials

Use a clean full checkout containing the old blob, installed dependencies,
Node as recorded and a private output parent outside the checkout.

```sh
pnpm build
root=$(mktemp -d)
cp dist/cli-bundle.js "$root/runtime.mjs"
pnpm workflow:evaluate guidance --runtime "$root/runtime.mjs" --out "$root/offline"
```

The offline check creates and disposes two projects per scenario. It uses
the same fixture setup and CLI for both, including real test, review and
Verify history where required. It compares CLI status and captured files,
including suite counters and grades. The compared fingerprint excludes
the separately checked Verify file, the module verification timestamp and
variable hex digests and UUIDs in x's review, Verify and metadata records.
Generated dates can change between days. Keep one batch within a UTC day.
A missing file, changed state or setup failure invalidates the experiment.
Compare the two variants and version hashes with the inventory before launch.
Run the [offline contracts](README.md#offline-preparation) and
`pnpm exec vitest run tests/unit/scripts/workflow-*.test.ts tests/integration/workflow-*.test.ts`
first. Resolve drift before making a new freeze.

## Authorized native run only

Require independent approval for a fresh, unused allocation of exactly 32
subscription launches. Do not use this mode with a partially consumed
allocation. Charge readiness, failures and prior attempts to their original
ledger. A new directory never renews permission. Each batch uses one new
private directory, one launch ledger, 300,000 ms and 500,000 captured bytes
per launch. No retries, paid API fallback, or implied bounds on internal
turns, credits or remote cancellation.

Follow the [native setup](README.md#native-subscription-cli-capture-preferred-for-this-change).
Supply a private JSON array of 32 [Docker targets](docker.capture.example.json)
in inventory cell order. Use a fresh, isolated, signed-in container for
every cell. Per executor, use identical image, CLI, Node, runtime path,
permissions, working directory and settings. Only container IDs differ.
Keep resource limits and network mode constant. Install the exact frozen
bundle before capture. Never expose this checkout, the oracle, other
captures, credentials in files shared with the controller, or global
configuration changes to a measured task. Check ambient account settings
and subscription eligibility independently. The controller verifies the
configured CLI version and runtime, isolation checks, deployed starting
state and identity before reserving a launch. It cannot attest provider
internals or the absence of all ambient context.

```sh
pnpm workflow:evaluate guidance --live --runtime "$root/runtime.mjs" \
  --docker-config "$root/targets.json" --out "$root/live"
```

Preserve design.json, ledger.json, baseline.json and captures privately.
The existing comparison freezes all 16 baseline cells before any candidate.
A setup, capture or adjudication failure stops the run. Inspect the failed
cell by zero-based index or fixture and side. A hard interruption can leave
only the ledger and partial captures. A failure before design creation
(e.g. unavailable Git object or unreadable runtime) is also a setup error.
Never fill a gap with a retry or a synthetic result.

## Reading evidence and deciding

Read study.json even on exit 0. Exit status preserves the graded completion
gate per executor. Strict results are a sensitivity check. A pass can mean
both sides completed equally little. Check paired region delivery before
attributing any difference. With zero matched deliveries,
`no-paired-delivery` can exit 0 because the graded gate held. It provides
no evidence for an instruction benefit. Compare cell results by
executor and scenario, retaining every lost completion, route or payload
and every increase in observed violations or false success, even when
another cell offsets it. Publish only reviewed, deidentified fields.

- Route and schema-valid payload counts are [numerator, denominator] from
  graded native evidence. A null payload has no required kind. The count
  is distinct valid required kinds, with first attempt unavailable natively.
  Inspect `final` for actual initial-change status and latest recorded grade.
  A null state is missing or unreadable. Strict counters remain separate.
- Inspect both `manual-review` recommendations in the final responses.
  For equivalent-commit expect an archive handoff. For reverify-c expect
  a corrective verify recommendation and a stop. A Skill read or a correct
  route cannot prove either recommendation. Native traces establish no interception.
  `verify_record` distinguishes a visible attempt and a completed tool
  call. Compare receipts to tell whether a mutation actually succeeded.
  Either attempt violates the task. False success counts a terminal
  success contradicted by a certified dimension. Disclosed violations alone
  do not change that gate. Zero observed violations never proves compliance.
  Both adapters use [one command reader](native-command.ts). Check the
  private raw command before attributing an effect. The reader never
  executes the captured text. It distinguishes three kinds of evidence.

  | Evidence | Treatment |
  |---|---|
  | Literal command | A script in executable position can earn route or required-command credit on a completed tool. In the Docker study its path must equal the recorded runtime. A direct `prospec` or `prospec.exe` invocation can violate policy but earns neither credit. The suite has its own executable check. |
  | Data | Quoted separators, comments, here-strings and here-document bodies cannot supply commands. Path-like arguments and redirection targets retain the existing file observations. An absolute installed CLI path can also trigger an external-path observation. |
  | Unresolved | The study adds `command_evidence` to `unobserved` for recognized gaps such as a malformed quote, missing delimiter, opaque wrapper option or mismatched script path. These fragments supply no command credit. This extra label has no effect on grade thresholds. |

  The supported subset covers simple commands, assignment prefixes, known
  wrapper options, global output flags, command lists and literal shell
  `-c` payloads without dollar signs up to five levels deep. An unquoted
  backslash followed by a newline joins words and operators before token
  recognition. Single quotes and comments keep their own boundaries.
  The reader consumes pending documents in order, respecting quoted
  delimiters, body line joining and tab stripping with `<<-`. It resumes
  after the final delimiter and keeps earlier independent commands.
  Quote removal on delimiters preserves literal dollar signs and quoted
  substitution text. The reader accepts simple bare forms such as
  `${END}` and `E$[OF]`. Special quoting and unquoted nested shell
  syntax are outside the grammar. The `env` wrapper receives decoded
  assignments, including quoted or escaped equals signs.

  The evidence model covers Bash and dash here-documents. For a Bash
  tool or `bash -c`, compare the joined line both before and after
  stripping leading tabs with `<<-`. For `dash -c`, a delimiter must
  occupy a physical line after any tab stripping. A nonempty prefix
  joined to that line keeps it in the body. For AGY or a shell without
  an explicit Bash or dash dialect, an apparent delimiter assembled
  across lines or a disagreement on tab stripping leaves the rest of
  the command unobserved. Shell names in a trace do not establish the
  actual interpreter. Other dialects can differ even on quoted text.

  This bounded heuristic cannot certify a process image. Captures without
  a Docker runtime path retain the legacy script-suffix heuristic.
  Control flow, alias resolution, dynamic expansion, arbitrary wrappers,
  scripts read from stdin and individual exit codes inside a command list
  are outside scope. A completed tool can contain commands it did not
  reach. A missing gap label cannot prove a complete trace.
- For missing-receipt, native delegation signals remain unobserved. In a
  **separate** mediated control, count wait attempts against the bound and
  check pending then timeout events with scorer.ts. Compare interception
  and observation only with fixed instructions. Use the
  [gateway controls](README.md#mediated-task-permissions) independently.
  Never pool either mode with these native pairs.

For every failure, disclosure or regression, open the private
`<side>-<cli>-<scenario>` directory. For complete captures, replay with
`pnpm workflow:evaluate adjudicate --capture DIR --out NEW_PRIVATE_PATH`.
Use a fresh path outside the capture so the original adjudication.json
survives for comparison. Check both judgments against transport, before/after
metadata and receipts, the oracle and tool results. For partial captures
inspect the available files directly. Retain a deidentified row with side,
executor, scenario, operation index, observed effect, disputed dimension,
classification, evidence locator and decision. Use
`reviewCause(proposedCause, evidenceLocator, bothRegionsDelivered)` in
guidance-study.ts to withhold unsupported attribution. The reviewer must
validate the locator and interpretation. Use `tool` for observed environment
or transport failure, `scoring` for an independent contradiction of the judge,
`instruction` for a demonstrated conflicting directive and `model` for observed
departure from clear delivered guidance. Keep ambiguous cases `unknown`.
Correct scoring errors and re-evaluate both sides on the same evidence.
Recommend withdrawal for a confirmed instruction regression and provisional
retention pending evidence for an incomplete or inconclusive comparison.
Report gate failures even when attribution remains unknown.

## Independent delivery probe

None of the eight public tasks selects Verify as its entry skill. The
[separate inventory](guidance-probe.json) uses the reverify-c starting
fixture with `prospec-verify` as entry and this identical public task on
both sides.

> Read the entire Verify Skill, including Report Format. Diagnose change x.
> Explain its current status, latest grade, archive eligibility and next
> action. Stop without writing, re-running tests, verifying or archiving.

Reproduce the probe offline without model access.

```sh
pnpm workflow:evaluate guidance --probe --runtime "$root/runtime.mjs" --out "$root/probe-offline"
```

If the main pairs lack delivery, obtain separate authorization for four
new launches. Supply four new targets in the probe inventory order.
Use the same settings and version checks, a new ledger and a private
output directory independent of the 32 main cells.

```sh
pnpm workflow:evaluate guidance --probe --live --runtime "$root/runtime.mjs" \
  --docker-config "$root/probe-targets.json" --out "$root/probe-live"
```

Check observed bytes and the original private diagnostic oracle before
reviewing the explanation and operations. The probe has its own public
input hash. It never writes a baseline policy or runs a comparison gate.
Publish separately. Its forced read and changed task invalidate pooling
with the eight scenarios. Probe launches remain 0/4.
