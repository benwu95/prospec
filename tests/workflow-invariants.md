# Workflow regression checks

Use a clean checkout containing these tests. Run from the repository root after installing the pinned dependencies and building the CLI. Vitest prints one JSON observation per diagnostic. To isolate a case, replace `early from plan` with another row key and starting status.

```sh
pnpm vitest run tests/unit/lib/{verify-grade,status-router-rules,archive-gate}.test.ts tests/unit/services/{change-status,verify-record}.service.test.ts
pnpm vitest run tests/e2e/cli-workflow-diagnostics.test.ts
pnpm vitest run tests/e2e/cli-workflow-diagnostics.test.ts -t 'early from plan'
```

## Independent checks

| Scope and reference | Allowed outcome | Counterexample to catch | Test under tests/unit |
|---|---|---|---|
| Normal station order, [lifecycle](../prospec/ai-knowledge/_status-lifecycle.md) | An earlier writable target is refused. The same writable target is a no-op. | tasks rewrites metadata on a request for plan | services/change-status.service.test.ts |
| Applicable grading inputs, [verification](../prospec/specs/features/sdd-workflow/us-29.md) | FAIL precludes promotion. Any in-session judgment caps the top grade at A. | One failed test plus self-review becomes A | lib/verify-grade.test.ts |
| Verified regrade, [US-42](../prospec/specs/features/sdd-workflow/us-42.md) | Persist B/C/D without regressing status. Never recommend archive. | B with zero retries goes to archive | services/verify-record.service.test.ts and lib/status-router-rules.test.ts |
| Accepted attempt, [US-47](../prospec/specs/features/sdd-workflow/us-47.md) | Repair missing evidence on replay with identical causal inputs. Keep one grant consumption and the original acceptance. | Second replay advances status again | services/verify-record.service.test.ts |
| Archive inputs, [metadata](../prospec/specs/features/drift-detection/us-5.md) and [provenance](../prospec/specs/features/drift-detection/us-14.md) | Missing or unprovable required evidence blocks entry even when other checks are exempt. | An unavailable test command excuses missing delta provenance | lib/archive-gate.test.ts |

The verified grid is synthetic. For each row with a null grade, substitute B, C and D separately. Pending escalation can halt or send the change to the granted station. A blocked premise otherwise sends it to explore. Outside these cases, a legacy streak at or above its bound without structured history halts for a human. The remainder return to verify. These checks describe route recommendations only.

With production code at `34c4f787` and Vitest 4.0.18, the original table recommended archive for 0 of 24,192 inputs. Removing only `reverify-below-bar` from a table copy produced 864 of 24,192. One witness was quick, grade B, no history, zero retries against a limit of one, no premise block or knowledge gap. The test recomputes the denominator and prints a witness and router source digest. Neither count is a permanent target.

## Pre-fix CLI observations

The [two missing verifier results](https://github.com/benwu95/prospec/issues/476) and [nine writer discrepancies](https://github.com/benwu95/prospec/issues/476#issuecomment-7608983393) use the same production revision above. Compare a later checkout by case and starting status. The executable inventory in [cli-workflow-diagnostics.test.ts](e2e/cli-workflow-diagnostics.test.ts) supplies the intended policy independently of CLI results. The suite checks that each observation is available. A corrected CLI can stop exhibiting any of these discrepancies.

Each replay uses a separate temporary Git repository. The helper freezes a user observation, seeds the station directly and verifies the effective pause list is empty. The default scale is standard. Early verification and verified fixtures configure a test command. Other fixtures have none. A missing test command can exempt the test gate only. These are real CLI calls on constructed states. They do not establish that the normal Skill sequence reaches those states.

| Case from status | Route before | Operation | Persisted effect at baseline | Expected under #476 |
|---|---|---|---|---|
| plan from plan | tasks | change tasks | tasks.md created and status tasks | Hold for a plan verdict |
| tasks from tasks | implement | change status implemented | implemented | Hold for a tasks verdict |
| early from story | plan | verify record | verified, A, exit 1 | Retain story |
| early from plan | tasks | verify record | verified, A, exit 1 | Retain plan |
| early from tasks | implement | verify record | verified, A, exit 1 | Retain tasks |
| review from implemented | review | check --record-review | Review provenance stamped, next verify | Require review evidence |
| composed from verified | archive | change log with verify grade C | A followed by C, next verify | Retain authoritative A |
| incomplete from verified | verify | archive --allow-incomplete after actual C | Moved to archive | Block known C |
| archive from verified | human halt | archive during pending verify escalation | Moved to archive | Resolve escalation first |
| missing from plan | tasks | change status implemented without tasks.md | implemented | Require tasks |
| scale from plan | tasks | Remove plan and delta, change scale quick, then change tasks | quick persisted, then tasks | Prevent a bypass of the required plan |
| pending from tasks | human halt | change status implemented during tasks escalation | implemented, still halted | Resolve escalation first |
| backfill from story | promote | change status implemented without scaffold or draft | implemented | Validate promotion |

All commands in the table exited zero except the three early verifications. Those used a configured test command and no prior review or test evidence. Each persisted A before the evidence phase reported changed live test provenance. No verify.md existed afterward. The status route then suggested archive. An actual archive attempt was outside these three probes.

- **Reproduced.** Both missing verdicts and all nine reported effects were observed across 13 inputs. The three early starts count as one reported effect. The two escalation inputs use a synthetic pending event with no grant. Verified fixtures record tests, merge an empty fixture review through the CLI, record its provenance and pass an archive dry run. The composed entry affects routing without an additional verify receipt.
- **Unreproduced.** None of these inputs at this revision. A future negative observation applies only to the recorded starting state and operation. Check the exit message, metadata change, archive move and follow-up output before attributing a refusal to any particular gate. Setup errors fail the test.
- **Permitted or disputed.** REQ-TEMPLATES-142 permits bypassing metadata completeness. Today that includes a low grade, in tension with REQ-TEMPLATES-171 and the narrower policy in #476. A proven backfill has specified task and provenance exemptions. The unpromoted fixture lacks that proof. An initially quick change may omit planning. REQ-LIB-087's human pause concerns routing and is disabled in these fixtures.
