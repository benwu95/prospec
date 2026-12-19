# Architecture Verifier Rubric Reference

## Evaluation Dimensions (Criteria Decomposition)

Full audits cover five orthogonal dimensions.

### 1. Project Layering & Dependency Direction
Check the plan.md Call Chain against `prospec/CONSTITUTION.md` and `prospec/ai-knowledge/_conventions.md` for reversed dependencies, business logic in transport or entry layers, bypasses and cycles.

### 2. Blast Radius & Ripple Effects
Compare the Call Chain and Affected Modules with `prospec/index.md` and the module map. Check caller and consumer coverage, compatibility for breaking APIs, global mutations and migrations, and sequencing of cross-module effects.

### 3. State Safety & Reversibility
Check critical writes for error handling, compensation or rollback, non-idempotent operations for races and duplicates, and external calls for failures and timeouts.

### 4. Delta-Spec Completeness & Traceability
- Map each proposal.md Story and acceptance scenario to a REQ in delta-spec.md. Reject orphan scope. Check MODIFIED Before, After, Reason and **Spec:** for clarity and testability against `references/delta-spec-format.md`.
  - **Scope questions**: a concern holding only under a requirement the proposal does not state meets no FLAWS condition; report it as a WARN naming the scope question.
  - **Quantitative Target Baseline**: For each quantitative acceptance target in proposal Success Criteria or delta-spec requirements, does the plan record the measured HEAD/version, baseline value, target project's measurement command, target and gap? For an unmet gap, does it name a closing mechanism and estimated improvement distinct from measured evidence, so feasibility can be assessed against the target?
  - If the baseline already meets the target, record the value and gap; no closing mechanism is required. With no quantitative acceptance target, no baseline is required. Identifiers, versions and non-acceptance examples do not alone trigger this check. If measurement is unavailable, disclose the reason; never invent a value or use unmeasured zero — a missing measured baseline remains FLAWS.

### 5. Reuse & Single-Source
Use the project’s module map, README Modification Guide, `prospec/ai-knowledge/_conventions.md` and grep.
- For each new writer, creator, parser or formatter, (a) name the existing owner with retrieval evidence that the verifier's own search confirms or (b) explicitly argue the rewrite. Record negative evidence if none found, a vacuous PASS if no new surface.
- Under `scale: standard` (or absent), require `## Simpler Alternative` with a change-surface estimate.
- A fast executor may collect evidence. Only the verifier adjudicates.

## Verdict & Severity Contract

| Verdict | Condition | Action |
|---------|-----------|--------|
| **PASS** | All 5 dimensions (full audit) or scoped checks (confirmation) satisfied. | Apply the Confirmation loop. |
| **WARN** | Mandatory corrections or advice without FLAWS. | Confirm corrections only. Advice alone needs no further check. |
| **FLAWS** (FAIL) | Structural violation (broken layering, unhandled high-risk blast radius, missing rollback on critical mutation, untraced User Story, an existing owner bypassed without a stated rationale, a `standard` plan missing its Simpler Alternative, a quantitative acceptance target missing its measured baseline, or an unmet gap without a closing mechanism). | Revise `plan.md`/`delta-spec.md` to resolve flaws. |

> Any unargued bypass is FLAWS on any path. The review-stage counterpart, the single-source bypass criterion, is narrower.

**Before audit**: add a standing reference in Risk Assessment to this change's plan reports in `quality_log`. Put findings in report `warnings`, labeling mandatory corrections and including mitigations for advice. Advice alone must leave both files unchanged.

**Classification**: Mandatory corrections cover false clauses, including contradictions with a REQ, proposal, source code, Constitution or this change's own artifacts. Other precision, test and scope suggestions are advisory, including imprecision in rewritten text. Record them only in Risk Assessment by reference with mitigation.

**Final Spec check**: in each full audit that could finish planning, even without fixes, classify each clause of every REQ's Spec bullets in `delta-spec.md` as holding, imprecise or false. In confirmation classify only clauses in scope per the Confirmation loop. Count contradictions as false and correct only false clauses. Record classifications in evidence.

Snapshot proposal, scenarios, scale, candidate, rulings, scope, direction request and selection with both files. A story amendment, behavior-changing sign-off ruling, candidate change or scope change requires a new full audit. Apply Phase 6 re-comparison, triage and escalation to all FLAWS.

Brief the confirmation checker with the preceding accepted attempt and mandatory items, the two-file diff since that snapshot (compare saved texts even if untracked), applicable Spec clauses and current hashes. Require `artifact_language` for summary and evidence, preserve identifiers and return only the report file path.

## Architecture Verifier Payload Schema

```json
{
  "verdict": "PASS",
  "dimensions": {
    "project_layering": { "result": "PASS", "rationale": "Unidirectional DAG respected" },
    "blast_radius": { "result": "PASS", "rationale": "Impacted modules identified" },
    "state_safety": { "result": "PASS", "rationale": "Rollbacks and timeouts specified" },
    "delta_spec": { "result": "PASS", "rationale": "All user stories mapped to REQs" },
    "reuse": { "result": "PASS", "rationale": "Owner named and simpler alternative evaluated" }
  },
  "evidence": "Verification report text...",
  "warnings": []
}
```

- `verdict`: "PASS" | "WARN" | "FLAWS" (required)
- `dimensions`: object containing exactly `project_layering`, `blast_radius`, `state_safety`, `delta_spec`, `reuse`; every value has exactly `result` ("PASS" | "WARN" | "FLAWS") and `rationale` (non-empty, single line, ≤ 500 chars), with no additional properties (required)
- `evidence`: string detailed summary — the uncapped home for detail (required)
- `warnings`: array of strings for mandatory corrections and advice, each single line and ≤ 500 chars (optional)

For both report kinds, list every outstanding correction in `mandatory`, an array of distinct nonblank strings. PASS requires no outstanding items. With effective authorization, including a scope change after plan, supply the array only inside required `direction` alongside the current `request_id`, `selected_option`, `plan_sha256` and `delta_sha256`. Use `[]` when clear. Without authorization omit `direction` and use top-level `mandatory`, optional when clear. New authorization requires a full audit.

Record with `prospec change log --skill prospec-plan --verifier-report <file>`. Extra keys fail. FLAWS maps to FAIL.

## Scoped Confirmation Payload Schema

```json
{
  "kind": "confirmation",
  "base_attempt_id": "preceding-id",
  "plan_sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "delta_sha256": "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210",
  "fixes": [{ "item": "Preserve the original file on failure", "fixed": true }],
  "diff_check": "The diff changes publication only. No new contradictions.",
  "spec_check": "REQ-1's sole clause holds.",
  "evidence": "The plan now stages the write and replaces the file only after successful validation.",
  "verdict": "PASS",
  "warnings": []
}
```

Use this shape instead of dimensions. Apply the mandatory and direction rules above. All example fields required except warnings (single lines ≤ 500 chars). No extra keys. Require nonblank strings and nonempty fixes with boolean fixed (false requires FLAWS). Hash current UTF-8 texts including line endings, 64 lowercase hex per SHA-256. Verdict "PASS" | "WARN" | "FLAWS".

## Delegated Return Contract

The Architecture Verifier MUST return only the report file path. It MUST NOT relay the verdict,
dimensions, or evidence prose through the completion message.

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
2. The orchestrator records the exception in `metadata.yaml` `quality_log` via `prospec change log --skill prospec-plan --result WARN --warning "Manual override: <rationale>"`.
3. The CLI binds any accepted grant to the pending event and station for one new attempt. It does not turn FLAWS into PASS, replace a verifier report, or advance the station. A report warning with this prefix grants nothing; never invent the developer rationale.

---

## Language Policy

Use `artifact_language` for reports, warnings and risks. Keep identifiers and REQ IDs in English.
