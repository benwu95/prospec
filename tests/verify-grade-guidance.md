# Verify grade guidance

## Rule owners

[Verify](../src/templates/skills/prospec-verify.hbs) reads the
[verifyGrades helper](../src/lib/template.ts) at sync time.

| Input | Derived guidance |
|---|---|
| [VERIFY_GRADES](../src/types/change.ts) | Activation and the Report Format grade list |
| [GRADE_RULES, WARNING_RESULTS, GRADE_A_WARN_BUDGET and GRADE_C_FAIL_CEILING](../src/lib/verify-grade.ts) | When a machine check skips, Report Format rows, warning counts and the independent self-verification cap |
| [gradeAdvancesStatus](../src/lib/verify-grade.ts) and its complement | Passing and held grades in Report Format, Record & Status Update, Knowledge Quality Gate, Output Contract and NEVER |
| [REVIEWABLE_STATUSES](../src/lib/workflow-admission.ts) | Recording prerequisite in Record & Status Update |

The [writer](../src/services/verify-record.service.ts) checks admission before
grading. The [CLI diagnostics](e2e/cli-workflow-diagnostics.test.ts) check refusal
without mutation at story, plan and tasks. They also check archive refusal after
A followed by C. Changing a grade cannot bypass the writer's other checks.
Evidence interpretation and the fresh-context instructions stay in the Skill.

## Drift controls

In a disposable checkout with dependencies installed, run the commands below.
First run both tests on the original. Then change just one threshold from 2
to 1 in verify-grade.ts. Run the first test, sync, rerun it, then run the
independent unit suite. Start each trial from the same clean checkout.

```sh
pnpm exec vitest run tests/contract/skill-format.test.ts -t 'keeps deployed grade guidance'
pnpm exec tsx src/cli/index.ts agent sync
pnpm exec vitest run tests/contract/skill-format.test.ts -t 'keeps deployed grade guidance'
pnpm exec vitest run tests/unit/lib/verify-grade.test.ts
```

Vitest 4.0.18 results for this change. The threshold edits touch no template
source. For template edits run `pnpm bundle` before sync.

| Trial | Before sync | After sync | Independent failures | Witness |
|---|---|---|---|---|
| Original | Pass | Pass | 0/29 | Two WARNs give A and two FAILs give C |
| GRADE_A_WARN_BUDGET = 1 | Fail | Pass | 3/29 | B instead of A |
| GRADE_C_FAIL_CEILING = 1 | Fail | Pass | 2/29 | D instead of C |

The unit tests retain literal expected grades. [Workflow comparisons](workflow-invariants.md)
and [on-demand Lean checks](lean-grade/README.md) remain separate. Ordinary sync,
build and downstream use require no proof tools.

## Paired instruction versions

Base commit `cdf164af603c961693367382d610e3e4bc886d8b`. For each deployment
the only changed bytes are inside the region starting at `## Report Format`
and ending immediately before `## Knowledge Quality Gate`. Both deployments
have identical regions. Keep all other inputs fixed when comparing instructions.
The measurements below establish text identity and size only.

| Deployment | Before Git blob | After Git blob |
|---|---|---|
| .agents (Codex, Copilot, Antigravity) | 43e9f28a46579906c893f755a03e936b58cdce89 | fcd940db9a69c227c7c186a840fc922f290237b8 |
| .claude (Claude Code) | 72090dde785d3b0179fe5ad35cbdcd3d8c63fa18 | 5cfa79d23948471e8ac550a4d8715aac9b601060 |

| Version | Region SHA-256 (UTF-8, LF) | Region / whole deployed Skill estimated tokens |
|---|---|---|
| Before | f7309b9b81303cc4361246346ece35a477d3ba128ef5326203e6e51a83ce439b | 1,615 / 10,615 |
| After | dd4ed58f6082301fa45560da2d0ada1ca8bbacb8c071ccbffa5a7f058ebebab8 | 1,520 / 10,520 |

Use `git cat-file blob <id>` with the table above in a checkout containing
both revisions. To reproduce the region hashes, pipe each blob through
`sed -n '/^## Report Format$/,/^## Knowledge Quality Gate$/{ /^## Knowledge Quality Gate$/!p; }' | shasum -a 256`.
The [startup fixture](fixtures/startup-loading-baseline.json) uses a different
render context and measures 10,611 → 10,516 with unchanged ceilings.

Selected changed lines from the deployed Skill follow. Use the complete
region for replay.

```diff
-A (Good): Mostly PASS, <= 2 WARN, no FAIL
-B (Fair): WARNs over the budget, no FAIL
+A (Good): <= 2 WARN, no FAIL, S unavailable
+B (Fair): > 2 WARN, no FAIL
+- Use the greater of two counts — warning strings and dimensions marked WARN or not-adjudicated. FAIL takes precedence.
+Recording requires `implemented` or `verified`. S/A alone cannot skip implementation.
+- on **B/C/D** leaves `status` unchanged. For an
+  already-`verified` change, "unchanged" means it stays `verified` — status never regresses.
+  A change whose latest grade is B/C/D is NOT archivable. Report this and the WARN/FAIL items, then
+  re-run `prospec-verify` after fixing them until the grade reaches S/A.
```
