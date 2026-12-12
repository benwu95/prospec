# Autonomous Pipeline Cascading Protocol Reference

This document defines the **Autonomous Pipeline Cascading Protocol** used by `prospec-ff` and cascading execution workflows.

---

## Scale-Driven Cascading Paths

The cascading workflow dynamically adapts its trajectory based on `metadata.scale`:

### 1. Scale: Quick (`scale: quick`)
- **Trajectory**: `story → tasks → implement → knowledge-update → review → verify → Tastemaker Sign-off`
- **Plan Bypass**: Skips `plan.md` and `delta-spec.md` by contract; moves directly from `proposal.md` to `tasks.md`.
- **Review/Verify Light Execution**: Evaluates against `proposal.md` acceptance scenarios; delta-spec compliance (2/5) is `not-applicable`.

### 2. Scale: Standard (`scale: standard` or unset)
- **Trajectory**: `story → plan → [plan sign-off, when paused] → tasks → implement → knowledge-update → review → verify → Tastemaker Sign-off`
- **Linear Progression**: Each station advances immediately upon meeting its entry and exit gates.

### 3. Scale: Full (`scale: full`)
- **Trajectory**: `story → plan (candidates + metrics) → [plan sign-off, when paused] → tasks → implement → knowledge-update → review → verify → Tastemaker Sign-off`
- **Candidate Selection**: In Phase 4 of Plan, generate orthogonal candidates, measure them with `prospec validate candidates`, and select in-session (`graded_by: in-session`). Without the pause the cascade continues into tasks after the plan gate and NEVER asks the human to choose.

### 4. Scale: Backfill (`scale: backfill`)
- **Trajectory**: `promote → knowledge-update → review → verify → Tastemaker Sign-off`
- **Entry, not a skip**: `prospec-promote-backfill` formalizes a reviewed `backfill-draft.md` and lands at `implemented`; plan and tasks are forbidden by contract, and `prospec status` never routes a backfill to them.

On standard and full, the plan sign-off pause (by default for a verified `ai-proposed` Premise, or via `workflow.pause_at: [plan]`; `PROSPEC_PAUSE_AT` decides alone per run, empty or `none` = no pause) has `prospec status` hold the change for a human plan sign-off — NEVER set `PROSPEC_PAUSE_AT` to skip it without an explicit human instruction.

Every next station above is what `prospec status` computes — the cascade consults it at each Step 5 [NEXT] and never keeps a route table of its own.

---

## Per-Station Execution Loop

Every station — whether reached via `prospec status` or by autonomous cascading — runs the SAME loop:

1. **Step 1 [LOAD]** — Run `prospec status`, then load the station it names: invoke — or re-invoke — its `prospec-<name>` Skill through this host's own skill mechanism, and read the fallback file it prints when that mechanism is unavailable — on every transition and re-entry, never from memory. If neither route yields the instructions, stop and name what is missing.
2. **Step 2 [ENTRY]** — Check the station's Entry Gates; if any FAILs, stop and resolve it before acting.
3. **Step 3 [EXEC]** — Execute the station per its `SKILL.md` and the references it loads on demand; loading a station never means its references arrived.
4. **Step 4 [GATE]** — Run the station's machine verifiers. For plan, complete Phase 6 before Step 5, even without a pause. On FAIL, apply the Oscillation Breaker (stop if state flips FAIL → PASS → FAIL ≥ 2) — never loop unbounded.
5. **Step 5 [NEXT]** — Run `prospec status` for the next station. `code: ESCALATE_TO_HUMAN`, HALT immediately and emit the CLI-produced `EscalationReport` with persisted lifetime ordinal, trigger and reasons; do NOT return to Step 1. `code: AWAITING_HUMAN_PLAN_SIGNOFF`: HALT; present scale-specific plan sign-off material, no `EscalationReport` (not a failure); resume Step 1 after human sign-off. `code: KNOWLEDGE_INPUT_INVALID`: HALT; present the named invalid knowledge-sync input, no `EscalationReport`; resume Step 1 after repair. Otherwise, return to Step 1.

---

## Station Transition Gates

An autonomous transition to the next station occurs **only** when all preconditions for the current station are satisfied:

| Current Station | Next Station | Transition Gate |
|-----------------|--------------|-----------------|
| **story** | `plan` — or `tasks` (`scale: quick`), or `promote` (`scale: backfill`) | `proposal.md` written with `## Stated Assumptions`; INVEST advisory check completed (recorded, never blocking). |
| **plan** | `tasks` | Architecture Verifier PASS or WARN on five orthogonal dimensions, recorded via `prospec change log --skill prospec-plan --verifier-report <file>`. Complete Phase 6 of `prospec-plan`. Advice alone needs no further check. A PASS or WARN with mandatory corrections requires a recorded successful confirmation. A Break-Glass grant alone never satisfies the verifier gate. It permits one retry. A pause also requires human sign-off on the current plan. |
| **tasks** | `implement` | Task Contract Verifier PASS (or advisory WARN) on bidirectional coverage, DAG layering and TDD closure, recorded via `prospec change log --skill prospec-tasks --verifier-report <file>`; a recorded FLAWS keeps `prospec status` on tasks until a later PASS/WARN. |
| **promote** | `knowledge-update` (affected-module Knowledge unsynced) — otherwise `review` | Promotion scaffold complete (`prospec validate promote-scaffold`), Knowledge synced at its exit, and `status: implemented` set — the backfill entry. |
| **implement** | `knowledge-update` (affected-module Knowledge unsynced) — otherwise `review` | 100% of code tasks checked off; Knowledge synced and stamped, then tests recorded and `prospec change status implemented` executed. |
| **review** | `verify` | `prospec-review` completes at the first full-lens round with zero unresolved criticals and zero unresolved majors. No trips, tests pass and review baseline stamped via `prospec check --record-review`. |
| **verify** | `knowledge-update` — or `archive` when affected-module Knowledge is already synced — or back to `verify` | Quality Grade **S** or **A** achieved (`status: verified`); a B/C/D grade — even after an earlier S/A — is routed back to verify by `prospec status`, never to archive. |
| **knowledge-update** | `review` — or `archive` when reached after verify (after Tastemaker sign-off and the human commit) | Affected-module Knowledge/count/generated assets synced and stamped. |

---

## Tastemaker Presentation & Human Gate

Final inputs are synchronized before the evidence is recorded — at the implement exit (`scale: backfill`: the promote-backfill exit).

When the pipeline completes final Verification with Grade S/A, reaching this boundary marks the **single commit point** for the change:

1. **Commit Boundary & Confirmation (S/A only)**:
   - **Confirm validated inputs**: Confirm Knowledge sync, freshness stamps and factual counts already belong to the validated inputs; an incomplete synchronization runs at the knowledge-update station `prospec status` names, and its stamp reopens the recorded evidence. Unchanged index members and effective content preserve current evidence across staging, commit and amend.
2. **Tastemaker Presentation Payload**: Present a structured delivery summary for the human Tastemaker:
   - **Verify Grade & Status**: S/A rating with verified timestamp.
   - **Delta-Spec Summary**: Overview of added/modified/removed requirements.
   - **Knowledge Sync Summary**: Confirmation of updated module READMEs and stamped freshness.
   - **Git Diff Summary**: Clean summary of modified/added files.
   - **Audited Deviations & Limitations**: Disclose any unadjudicated requirements, baseline limitations, or deviation findings with their `verify.md` anchors, rather than submerging them in an aggregate PASS.
3. **Strict Invariant — Human Commit Prompt**:
   - The Agent **NEVER** automatically commits, pushes, or archives without explicit human approval.
   - Prompt the user to commit the change as a single atomic-by-feature commit folding implement, review, and verify fixes plus knowledge sync together (`feat: <description>`).
   - After the commit lands and before pushing, re-run the project's knowledge-sync mechanical gate if declared. Before re-verifying, inspect `knowledge-health` and name the modules whose Knowledge needs reconfirmation; their synchronization runs at the knowledge-update station, and its stamp reopens the recorded evidence. Commit equivalence preserves content evidence, while Knowledge freshness is assessed separately.
4. **Sign-off Options for Developer** (the final delivery sign-off; the plan sign-off is a separate Step 5 loop-exit):
   - **Approve**: Run the git commit command and advance to `prospec-archive`.
   - **Steer / Adjust**: Request additional changes, refinements, or re-verification.

**Presenting a human decision**: for each viable option, state its concrete reversal cost — what is redone if it proves wrong now, and after implementation. Cite the rule or evidence behind the recommendation, and give the strongest non-recommended option the condition under which it would be right. Draw on the gate's existing material rather than restating whole reports. A decision the human already stated is not asked again, and nothing here adds a question where the station decides autonomously. A stop condition already stated to the human, once reached, makes its action the first recommendation; recommending anything else first names the premise that was overturned. After repeated non-convergence, quantify what leaving the work undone actually costs — real usage, safeguards already in place — before recommending more attempts.

---

With Knowledge exclusion enabled, the shared test gate may reuse compatible evidence; review/context freshness, Knowledge checks and pre-merge CI still apply.

## Human Escape Hatch

- Developers may pass `--no-cascade` or invoke individual station skills (e.g. `prospec-plan`, `prospec-review`) at any point to step manually.
- If execution is interrupted, running `prospec status` indicates the current node and suggested next step for seamless resumption.
- A cascade runs its stations in the orchestrating context; ending it at a station boundary lets each later station start in its own context. When the developer ends it there, that station closes with its own Next-Step Handoff, and `prospec status` in a new context continues the change. Exploration is the exception: it writes no artifact, so its findings reach `prospec-new-story` in the same context.
- While a cascade runs, the new-context recommendation of a station's Next-Step Handoff and of the `prospec status` `context:` line applies only after the cascade has ended; a halt the loop resumes from does not end it.

## Escalation Decision (CLI-Owned)

- Present CLI trigger/lifetime ordinal/exits/recommendation; stop.
- Only human `Manual override: <reason>` composed WARN grants one event/station attempt; observations/report warnings grant none. Replay consumes none; resolution expires grants; tests independent.
- Re-scope keeps amendment gates/status, no unlock. PASS retains history/prose/fences.

### Abandon an attempt

`prospec change abandon <name> --reason <text>` → `archiveDir` (main worktree `.prospec/abandoned/`). `--overturned`: disproved leaves. Save work → stage metadata → verify/publish → clean source; inspect partial paths; no auto-unlock.

Report preservedFileCount: manifest entries, not gitlink pins; worktree not restored. Human decides keep/restore via preservation/version control. Restore requires explicit authorization; reuse prior decision.
