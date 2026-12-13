# Tasks guidance and implementation completion

[CLI cases](e2e/cli-tasks-guidance.test.ts) use the [Plan observation helper](e2e/helpers/planning.ts).
Each case supplies both a route and a write outcome. The helper checks
`status --json`, its gate and unchanged metadata bytes, then the exit code
and persisted status or the refusal remedy and unchanged bytes.

Run `pnpm exec vitest run tests/e2e/cli-{tasks-guidance,station}.test.ts -t 'Tasks guidance matrix|backfill promotes without Plan'`.

- Each of quick, standard and full replays 12 histories with a complete
  task and no test command. Only standard and full have a passing Plan
  report. With the Plan pause enabled at Tasks, a missing Tasks report or
  an ordinary note still holds the change. A grant permits a retry only.
  Distinct audit evidence drives the retry limit.
- Each scale also crosses four lists with five test conditions. A passing
  Task Verifier routes to Implement even when the write must fail.
  Recorded failure follows a real pass, and changing an indexed file
  stales a real pass. Missing, failed and stale evidence produce distinct
  diagnostics. Only a fresh pass or the no-command exemption reaches the
  task check. The exemption records a warning only on a successful write.
  Open code or a missing file blocks completion. Unchecked reminders do
  not block it, even when there are no code tasks.
- [Backfill](e2e/cli-station.test.ts) takes the promotion route. With no
  test command, first refuse the missing draft, then admit the scaffold
  without a Plan or Tasks report. This makes 98 route/write pairs in 97 tests.

## Drift controls

Use [workflow-mutants.config.ts](helpers/workflow-mutants.config.ts) with
`WORKFLOW_MUTANT` unset for the originals. Set it to one row at a time.
Require the named applied mutation and the specified failures. The transform
changes one match in memory and leaves the checkout untouched.

```sh
pnpm exec vitest run --config tests/helpers/workflow-mutants.config.ts tests/contract/skill-format.test.ts -t 'deployed Plan guidance|distinguishes Tasks guidance|tasks-verifier-rubric.md defines|renders verifier-rubric-base partial|candidate and rubric adaptation'
pnpm exec vitest run --config tests/helpers/workflow-mutants.config.ts tests/e2e/cli-tasks-guidance.test.ts -t 'missing report|passing report|unfinished, (no command|passing)|finished, (no command|passing)'
```

| WORKFLOW_MUTANT | Selection | Expected failures |
|---|---|---|
| tasksGuidance | Contract | 2/5. The rendered direct-entry rule drops the verdict. Both deployment equality and the cascade rule fail. |
| tasksHeading | Contract | 1/5. Append an optional qualifier to FF Phase 4, leaving the old deployment in place. |
| tasksCompletionGate | Contract | 2/5. Halve the code-task threshold. Both deployment equality and the completion rule fail. |
| tasksRoute | CLI | 3/18. A missing report routes to Implement on all three scales. |
| tasksWrite | CLI | 3/18. The direct write accepts a missing report despite the correct route. |
| tasksCompletion | CLI | 6/18. Bypass unfinished work in the service after passing tests or a no-command exemption. |

Vitest 4.0.18 detected all six mutations. The other selected tests passed
in each run, including the passing-report and finished-list controls.
[Contract checks](contract/skill-format.test.ts) group four hosts by two
deployment roots, render with the group's capabilities, and compare ordered
headings and bodies for Tasks, FF and both copies of the rubric and cascade.
Separate checks pin the report command, destination and completion gate.
The CLI fixtures use only local commands. No live model is involved.

## Text assertion inventory

Compare `40f9fde4` with this revision using the [Plan counting rules](plan-guidance.md#text-assertion-inventory).
Count fixed prose literals passed to toContain or toBe and regex literals
passed to toMatch once per source site, including negatives. Exclude
selectors, structural values, CLI tokens, mutation inputs and generated
versus deployed equality. Scope is the following whole tests by title
prefix in skill-format.test.ts. The shared command helper checks tokens.
The new CLI table also checks three dynamic refusal fragments (missing run,
exit 1 and stale run) outside the rendered-prose count.

| Test | Fixed before → after | Regex before → after | Coverage |
|---|---|---|---|
| tasks-verifier-rubric.md defines | 7 → 5 | 0 → 0 | Retain all four dimension titles and the ban on prescribing CLI layers. Drop two duplicates below. |
| keeps deployed Plan guidance | 0 → 0 | 0 → 0 | Compare full headings, order and bodies, including both rubric copies. |
| separates the Plan verifier command | 0 → 0 | 1 → 1 | Preserve the independent Plan sign-off rule after sharing the command check. |
| distinguishes Tasks guidance | 0 → 0 | 0 → 2 | Pin failure recovery, missing report and direct entry on the Tasks row, then the code threshold and test-before-write sequence on the Implement row. |
| Total | 7 → 5 | 1 → 3 | Two duplicated phrases removed, two distinct gate checks added. |

For each version, run the three rubric tests in the Contract selection
(`tasks-verifier-rubric.md defines`, `renders verifier-rubric-base partial`,
`candidate and rubric adaptation`). Inline the verifier-rubric-base partial
only in the bundled Tasks rubric, resolving its verifier skill to
`prospec-tasks`. Confirm the unchanged expansion passes 3/3. Then replace
one phrase at a time with `Altered` and check each substitution applied.

- `Break-Glass Override` failed 3 tests before and 2 after. The retained
  exact heading and section-scoped rationale checks both detect the edit.
- `Language- and Architecture-Agnostic Principle` failed 2 before and 1
  after. The retained adaptation check requires exactly one marked label.

These probes isolate the Tasks copy so Plan cannot cause a false positive.
Existing title, reference, schema and ordering checks remain.
