# Task Verifier Rubric Reference

## Evaluation Dimensions (Criteria Decomposition)

Full audits compare tasks.md with proposal.md for quick, otherwise delta-spec.md and plan.md.

### 1. Bidirectional Contract Coverage
- **Forward REQ-ID Coverage**: Every requirement ID in `delta-spec.md` (e.g. `REQ-001`) — or acceptance scenario in `proposal.md` under `scale: quick` — must be explicitly covered or referenced in the task descriptions.
- **Backward Plan Traceability**: Every implementation task in `tasks.md` must directly trace back to an Implementation Step in `plan.md` (or User Story in `proposal.md`). No phantom tasks or ungrounded scope additions.

### 2. DAG Dependency & Layering Topological Order
Order tasks from lowest to highest dependency per `prospec/CONSTITUTION.md`, `prospec/ai-knowledge/_conventions.md` and `module-map.yaml`. No entry point precedes its dependencies.

### 3. TDD Module Test Closure
Require a Tests task in the project’s test framework for every new or changed module identified by the planning inputs.

### 4. Task Sizing & Schema Compliance
- **Rule Source**: `references/tasks-format.md`.
- **Checks**:
  - **Kind Markers**: Non-code tasks must carry their required `[M]` (manual) or `[V]` (verification) marker; code tasks remain unmarked (citing `references/tasks-format.md §4` as the single frozen definition).
  - **Granularity**: Tasks should be right-sized (ideally 20–100 lines each, 15–25 tasks total; avoid micro-tasks <10 lines and monolithic tasks >200 lines).

---

## Verdict & Severity Contract

| Verdict | Condition | Action |
|---------|-----------|--------|
| **PASS** | All four dimensions or scoped checks satisfied. | Apply the Confirmation loop. |
| **WARN** | List non-structural factual errors as mandatory. Minor sizing concerns are advisory. | Confirm corrections only. Advice alone needs no further check. |
| **FLAWS** (FAIL) | Structural defect (uncovered REQ-ID, inverted dependency ordering, missing test task for affected module, missing `[M]`/`[V]` marker). | Revise `tasks.md` to resolve flaws. |

---

## Task Verifier Payload Schema

For confirmation, brief the checker with the prior attempt, its mandatory items, the tasks.md diff from the saved snapshot and current hash.

```json
{
  "verdict": "PASS",
  "dimensions": {
    "bidirectional_coverage": { "result": "PASS", "rationale": "100% forward REQ and backward plan coverage" },
    "dag_topological_order": { "result": "PASS", "rationale": "Bottom-up dependency order preserved" },
    "tdd_module_closure": { "result": "PASS", "rationale": "All affected modules have test tasks" },
    "task_sizing_schema": { "result": "PASS", "rationale": "Kind markers and sizing guidelines satisfied" }
  },
  "evidence": "Verification report text...",
  "warnings": []
}
```

- `verdict`: "PASS" | "WARN" | "FLAWS" (required)
- `dimensions`: object containing exactly `bidirectional_coverage`, `dag_topological_order`, `tdd_module_closure`, `task_sizing_schema`; every value has exactly `result` ("PASS" | "WARN" | "FLAWS") and `rationale` (non-empty, single line, ≤ 500 chars), with no additional properties (required)
- `evidence`: string detailed summary — the uncapped home for detail (required)
- `warnings`: array of string advisory notes, each single line and ≤ 500 chars (optional)

List every outstanding correction in `mandatory`, an array of distinct nonblank strings. Omit it only when clear. PASS requires no outstanding items. No extra keys.

For confirmation replace dimensions with `kind` = `confirmation`, `base_attempt_id`, `tasks_sha256` (current UTF-8 including line endings, 64 lowercase hex), nonempty `fixes` array of `{item, fixed}` pairs (`fixed` is boolean, false requires FLAWS), and `diff_check`. Keep evidence, verdict and optional warnings. Require nonblank strings.

```json
{
  "kind": "confirmation",
  "base_attempt_id": "preceding-id",
  "tasks_sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "fixes": [{ "item": "Correct the test path", "fixed": true }],
  "diff_check": "The new path exists but the revised task names the wrong test runner.",
  "evidence": "The test suite uses the project runner.",
  "verdict": "WARN",
  "mandatory": ["Correct the test runner"]
}
```

Record with `prospec change log --skill prospec-tasks --verifier-report <file>`. FLAWS maps to FAIL.

## Delegated Return Contract

The Task Verifier MUST return only the report file path. It MUST NOT relay the verdict, dimensions,
or evidence prose through the completion message.

---

## Physical Receipt Verification Protocol

Before consuming either report, apply the Physical Receipt Verification Protocol defined in [`delegation-protocol.md`](delegation-protocol.md) — its bounded wait, bounded re-spawn and disclosed degradation included. Use the corresponding schema above, enforced by `prospec change log --verifier-report`; never create a dummy report or a synthetic PASS.

---

## Confirmation loop

1. The first full PASS or WARN ends the full-audit loop. Before edits retain the exact UTF-8 snapshot with each accepted attempt. On re-entry check the snapshot, pending items and external inputs. Changed inputs outside the fixes or an unreliable comparison require a new full audit, subject to authorization and outstanding decisions.
2. Before dispatch check `confirmation` in the latest report result (`change log --json`) or active-station `status --json`. If absent, no confirmation is due. Never infer items from warnings. The CLI tracks `count` and `limit` per station and full audit using `workflow.max_verifier_confirmations` (default 1). A replay adds no round.
3. When `halted`, present the outstanding batch and wait for an explicit developer decision before dispatch. Only then add `--resolve-attempt <id> --resolution "<reason>"` to the next `--verifier-report`, even a replacement full audit. Use that `attemptId` and the developer’s decision. Omit both flags otherwise. Each new hold needs a fresh decision.
4. With pending items, repair the batch. Correct known falsehoods. Have the checker independently verify any false positive or risk disposition. Confirm the preceding accepted report’s `mandatory` items exactly once each, verbatim, using its `attemptId` as `base_attempt_id`. Check additions, edits and deletions since that snapshot for new false claims and contradictions. Use unchanged text only as evidence unless pending items cover it. Run no full dimension audit in confirmation.
5. For an unresolved fix or structural defect report FLAWS and return to full audit under retry and escalation rules. Otherwise report new mandatory findings as WARN and repeat from step 1. Require a recorded PASS or WARN on the current version with no outstanding mandatory corrections before handoff. Neither a reply nor an interim route suffices.

> **Language- and Architecture-Agnostic Principle**: Read `prospec/CONSTITUTION.md`, `prospec/ai-knowledge/_conventions.md` and `module-map.yaml` for local layers and test rules.

## Break-Glass Override (Manual Bypass)

During escalation only, for a false positive or deliberate exception:
1. The developer provides an explicit rationale explaining why the flagged item is acceptable.
2. The orchestrator records the exception in `metadata.yaml` `quality_log` via `prospec change log --skill prospec-tasks --result WARN --warning "Manual override: <rationale>"`.
3. The CLI binds any accepted grant to the pending event and station for one new attempt. It does not turn FLAWS into PASS, replace a verifier report, or advance the station. A report warning with this prefix grants nothing; never invent the developer rationale.

---

## Language Policy

Use `artifact_language` for reports, warnings and risks. Keep identifiers and REQ IDs in English.
