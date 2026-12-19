# Plan guidance and CLI transitions

[Plan cases](e2e/cli-plan-guidance.test.ts) provide the action sequence,
expected route with the pause off and on, and expected write outcome.
[checkTransition](e2e/helpers/planning.ts) reads the real CLI's status JSON,
checks the gate and metadata bytes, runs the requested writer and checks its
exit code, refusal remedy and unchanged bytes or persisted target status.
Reuse this interface with station-specific inputs and expectations.

Each of 20 histories runs at standard and full scale. After preparing the
history once, replay four independent copies for `PROSPEC_PAUSE_AT=none` or
`plan` and `change tasks` or `change status tasks`. This gives 160
route/write pairs. The [two additional controls](e2e/cli-station.test.ts)
exercise quick and backfill with the pause enabled. No live model is involved.

- A missing or failed audit blocks both paths. Distinct audit evidence drives
  the retry limit. A grant permits another attempt while direct entry stays
  blocked. A successful retry resolves the event.
- When paused, an unsigned audit cannot authorize routing or direct entry.
  Editing either file covered by a legacy signature reopens the choice.
  A newer report supersedes the signature even on unchanged files.
  Legacy signatures without a digest still count by position with an
  unstamped version, but cannot release a digest-stamped audit.
- The CLI examples check technical admission. Follow the Skill's phase gates
  and human approval rules when performing the workflow.

## Drift controls

From the project root with dependencies installed, run both commands on the
original and rerun with the indicated environment variable. The transform in
[workflow-mutants.config.ts](helpers/workflow-mutants.config.ts) requires one
match and prints the applied mutation. It leaves the checkout unchanged.

```sh
pnpm exec vitest run --config tests/helpers/workflow-mutants.config.ts tests/contract/skill-format.test.ts -t 'deployed Plan guidance|Plan verifier command|ff stops before plan|cascade names the plan sign-off'
pnpm exec vitest run --config tests/helpers/workflow-mutants.config.ts tests/e2e/cli-plan-guidance.test.ts -t 'missing report|signed$'
```

| WORKFLOW_MUTANT | Suite | Expected failures in the four selected tests |
|---|---|---|
| planGuidance | Contract | 2. Change the rendered cascade rule while retaining old deployments. Both fresh/deployed equality and the direct-entry clause fail. |
| planPause | Contract | 2. Replace FF's halt with continuation. Deployment equality and the scale-specific FF gate fail. |
| planHeading | Contract | 3. Change the FF skip scale in the fresh heading. Deployment equality and both quick-heading lookups fail. |
| planRoute | CLI | 2. Remove the router's missing-report check. Both scales fail at status. |
| planWrite | CLI | 2. Remove the writer's missing-report check. Both scales fail at direct entry. |

Vitest 4.0.18 detected all five mutations. Signed controls still advanced
under both behavior mutations. Run the complete matrix with
`pnpm exec vitest run tests/e2e/cli-{plan-guidance,station}.test.ts -t 'Plan guidance matrix'`.
The [contract](contract/skill-format.test.ts) groups the four registered hosts
by shared Skill path and compares full headings, order and section bodies
for Plan, FF, both rubric copies and both cascade copies using their shared
capabilities. In a separate deployment-only probe, changing the FF heading
from quick to full passed the old prefix comparison and failed full heading
equality with the original bundle.

## Text assertion inventory

Compare `6f55eadb` with this revision. Follow the [Review inventory](review-escalation.md#text-assertion-inventory)
and count each fixed prose literal passed to toContain or toBe and each
regex literal passed to toMatch once per source site, including negatives.
Exclude selectors, structured values, CLI tokens, mutation inputs and
generated/deployed equality. The new CLI tests use structured expectations.
The table identifies whole tests in skill-format.test.ts by title prefix.

| Test | Fixed before → after | Regex before → after | Purpose |
|---|---|---|---|
| cascade Step 5 HALTs | 1 → 1 | 4 → 4 | Preserve separate escalation, pause and invalid-input actions. Keep pause and invalid-input codes out of the station column and table respectively. |
| ff stops before plan | 0 → 0 | 3 → 2 | Check authorization before verification and automatic handoff. The scale-specific gate below covers the removed duplicate halt check. |
| plan Phase 8 HALTs | 0 → 0 | 2 → 2 | Preserve the return to the Phase 4 decision, refusal to recommend tasks and the missing-report remedy. |
| cascade names the plan sign-off | 2 → 2 | 1 → 1 | Keep the standard path, pause precedence and explicit standard/full FF halt. |
| keeps deployed Plan guidance | 0 → 0 | 0 → 0 | Compare fresh and deployed ordered sections. |
| separates the Plan verifier command | 0 → 0 | 0 → 1 | Pin the missing-report condition and shared direction gate even if a wrong rule is synchronized. |
| Total | 3 → 3 | 10 → 10 | One duplicate removed and one distinct check added. |

Separately, the new contract checks one destination token and one exact
verifier command across Plan, FF and the unique cascade Plan row. Existing
schema, title, reference and order checks remain. For the two FF tests
selected above, the unmodified pair passed on both versions. Applying the
same `planPause` substitution to the base bundle failed both. The retained
scale-specific test still failed after removal, independently of deployment
equality.
