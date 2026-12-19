# Mid-Implement Scope Change Reference

Read when a finding during implement overturns part of the plan; the status never returns to plan. Handle it at the lowest layer whose handling resolves the finding. The layers nest (a wrong acceptance scenario usually takes its REQs and tasks with it), so that is the most upstream layer the finding overturns: the finding's layer, which decides the path that starts.

## Task Layer

The task is unnecessary or wrong while its REQs and acceptance scenarios still hold. Remove or rewrite the task in tasks.md with a one-line reason that is not a checkbox line, and keep the Total Tasks count equal to the checkboxes; never check off a task that was not implemented. A checked task whose implementation is withdrawn: remove only that task's changes, never reverting a whole file or the working tree (other tasks' uncommitted changes share it), then remove its line or replace it with a rewritten, unchecked task line.

## REQ Layer

A requirement proves wrong or incomplete. Update delta-spec.md and plan.md with the deviation reason. Re-run the independent verifier of the `prospec-plan` Architecture Verification phase from a new full audit without changing status. Record each full audit until it is PASS or WARN, subject to escalation. Complete Phase 6 before resuming implementation. Advice alone needs no further check. A PASS or WARN with mandatory corrections requires a recorded successful confirmation. Use `change log --json` confirmation state here. If halted, stop for the Phase 6 decision before dispatch. Treat prior direction authorization as a human sign-off and audit the actual choice. When the plan carried a human sign-off, the developer signs off the updated version after Phase 6. Removing behavior a graduated requirement promises is a `breaking-change`.

## Acceptance-Scenario Layer

A frozen acceptance scenario proves wrong. Change it only through `prospec change story <name> --amend-scenarios --reason "<text>" --expected-digest <sha256>`; the amendment is recorded as late-capture; under standard and full, one made from `tasks` onward caps the grade at A without spending a WARN when fully adjudicated with valid context and nonempty requirements.

## Direction Layer

The finding overturns the change's direction or disproves its Premise. Run `prospec change abandon <name> --reason <text>`, adding `--overturned <field>` for each disproved Premise leaf, and follow the command's output for preservation and cleanup. A later attempt starts from a new story whose proposal states its `retry_difference`.

## Rewritten Artifacts

Whatever the finding's layer, every artifact its handling rewrites takes its own layer's handling steps, even where that layer's opening condition does not hold: a rewritten delta-spec.md or plan.md takes the REQ Layer steps, a rewritten tasks.md the Task Layer steps. The finding's layer exempts no rewritten artifact.

## Developer Decision

When the finding's layer is the REQ, acceptance-scenario or direction layer, or its handling would rewrite delta-spec.md or plan.md, stop with the finding and a recommendation before that handling, and act only on the developer's explicit decision on that change; a general delegation decides neither it nor a `workflow.always_escalate` category. A task-layer finding whose handling rewrites only tasks.md needs no decision.

## Quick Scale

The proposal.md acceptance scenarios are the spec, with no plan.md or delta-spec.md: the REQ layer folds into the acceptance-scenario layer, and `prospec-plan` refuses quick.
