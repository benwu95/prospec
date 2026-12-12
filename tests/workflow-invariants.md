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

## Replaying commands

Run from a checkout with the sequence tests. Measurements below use production revision `2b09759ee17e42d52f62263cb48142a16d7ae914`, Node 24.20.0, Vitest 4.0.18 and fast-check 4.11.0 on macOS arm64.

```sh
pnpm exec vitest run tests/unit/services/verify-record.service.test.ts -t 'workflow commands'
pnpm exec vitest run tests/e2e/cli-workflow-diagnostics.test.ts -t 'normal archive|isolated pre-fix'
```

The [model](helpers/workflow-sequences.ts) starts at implemented, standard, with no verifier verdicts and two pending-event triggers. A synthetic override grants one attempt for the second event. The service accepts A with a missing-delta warning. Failing Constitution on a new assessment produces C. The memfs assertions check persisted attempts and evidence. The router uses the recorded grade with otherwise clear routing inputs. A separate Git fixture records actual A and checks normal archive with and without a C reassessment. This preserves the distinction between routing and archive admission.

The ordinary sample uses seed 487, 24 runs of at most 12 commands each. Of 147 generated commands, 45 executed (22 unauthorized, 13 grant, 4 accept, 3 failed evidence writes, 2 replays, 1 regrade) and 102 missed a precondition. Two mandatory sequences run separately. The unauthorized operation must run and observe refusal. It is never counted as a skipped authorization.

[fast-check replay](https://fast-check.dev/docs/advanced/model-based-testing/#replay-model-based-tests) needs both the property path and the commands replay path. The injected fault shrank once to `grant`. This command **should fail** with `injected grant failure`:

```sh
WORKFLOW_INJECT=grant WORKFLOW_SEED=487 WORKFLOW_PATH='4:1' WORKFLOW_REPLAY='CAABAB:q' pnpm exec vitest run tests/unit/services/verify-record.service.test.ts -t 'executes every operation'
```

### Pre-fix replay for #476

Seed 549 selects four independent probes in this order. Each starts from its own fixture. The shortest known traces below exclude setup. Use the case names above with `-t` to replay them separately. When fixing #476, assert the intended policy from the inventory on these inputs. A nonzero exit alone cannot show a write was rejected.

| Probe and starting conditions | Shortest known trace | Route and observed effect |
|---|---|---|
| early from plan, no verdict | Direct `verify record` with the diagnostic dimensions | tasks recommended, exit 1 after writing verified and A without verify.md |
| pending from tasks, pending tasks escalation | `change status implemented` | Human halt, exit 0 and implemented |
| scale from plan, plan and delta removed | `change scale quick` → `change tasks` | tasks recommended, both exit 0, quick then tasks with tasks.md |
| missing from plan, no tasks | `change status implemented` | tasks recommended, exit 0 and implemented without tasks.md |

### Targeted mutation comparison

Run `node --import tsx tests/helpers/compare-workflow.ts` on demand. The [test-only transform](helpers/workflow-mutants.config.ts) changes one source fragment in memory per process. The runner checks the mutation receipt and compares executed test names to an unmodified run. It prints failures and a witness for each group. Only assertion messages matching the selected behavioral change count as detections. Generated failures also require a nonempty command trace. Unrecognized failures invalidate the run, including a changed assertion format. The generated group selects only the sampled property. The existing group runs the verify-grade, status-router-rules and verify-record suites excluding the new workflow commands. Durations include Vitest startup.

| Version | Existing failures / executed | Elapsed | Generated failures / executed | Elapsed | Shrunk operations |
|---|---:|---:|---:|---:|---|
| Original | 0/183 | 3206 ms | 0/1 | 835 ms | None |
| Applicable FAIL yields A instead of C | 14/183 | 3153 ms | 1/1 | 908 ms | grant → accept → regrade |
| Disable reverify-below-bar | 1/183 | 2993 ms | 1/1 | 880 ms | grant → accept → regrade |
| Duplicate the grant consumption | 2/183 | 3149 ms | 1/1 | 759 ms | grant → accept |

Both groups detected 3/3. Each missed 0/3. Manual equivalence assessment found 0/3 equivalent because the returned grade, selected route or persisted consumption count changed. There were 0/8 timed-out processes and 0/8 infrastructure errors. These three mutations show no additional detections. They do not estimate overall mutation coverage. The 60 s per-process timeout is separate from a detection. Use `WORKFLOW_TIMEOUT_MS=1` to exercise that path. An absent or unreadable report also invalidates the comparison.
