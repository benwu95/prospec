# Metadata (metadata.yaml) Format Reference

`.prospec/changes/{name}/metadata.yaml` is **CLI-written, skill-read**. Never hand-serialize it. Writers include `change story`, `change plan`, `change tasks`, `change scale`, `change related-modules`, `change auto-draft`, `change status`, `change direction`, `change log`, `verify record`, `check --record-review` / `--record-tests`, `change abandon` and `archive`.

The CLI's `ChangeMetadataSchema` owns field semantics; `prospec/ai-knowledge/_status-lifecycle.md` owns transitions; `metadata-completeness` enforces the required-field floor. Consult command `--help` for inputs.

---

## Read and update boundaries

Extensible metadata objects preserve unknown values: root; `quality_log` entries, `dimensions`, `escalation` variants and `accepted` receipts; provenance and `test_attempt`; `acceptance`, `revisions` and `scenarios`; `abandonment`, its escalation and `overturned` entries. At these modeled layers, own `__proto__` is rejected before projection. Opaque unknown values and raw `test_policy` remain uninspected and preserved; `retry_of` stays strict, and recognized/new policy descriptors use strict `TestPolicySchema`.

`New*` build views keep compile-time modeled-field checks; ordinary object runtime parsing strips unknown keys, unlike read views. `warnings` and acceptance `revisions` retain additive defaults. Same-round counts retain unknown nodes/comments and clear omitted modeled optionals; retained aliases into replaced nodes refuse; freeze preserves pending baseline extras, and amend preserves history. New provenance/attempt snapshots and terminal abandonment replace their owned subtree, including old extras. Document writes preserve untouched fields/comments; object writes preserve values, not original YAML comments or layout.

## Abandonment and retry

`prospec change abandon <name> --reason <text> [--overturned <field>]` owns terminal `abandoned` metadata: `reason`, `at`, `from_status`, `escalation` (last trigger/ordinal or null), `overturned` (scalar Premise leaves/values), `premise_note`, `manifest`. CLI returns `archiveDir` in the main worktree project: first available `.prospec/abandoned/YYYY-MM-DD-name/`, then `-2`, `-3`, … . Incomplete publication blocks retry; inspect its external history operation and retained paths; do not auto-unlock.

Preservation does not restore work. Restoration is a human decision requiring explicit authorization.

`retry_of` links completed same-issue attempts: `archive` is an abandoned entry ID with digest; empty means no matches, absent means legacy. Creation reports reasons, retains supplied proposals; skills author the difference. Abandoned entries never enter successful archive/finalize or review-yield.

## Canonical field order

`name` → `created_at` → `status` → `scale` → `related_modules` → `description` →
`quality_log` → `plan_directions` → `review_provenance` → `test_provenance` → `test_attempt` → `delta_spec_provenance` → `issue` → `acceptance` → `premise_version` → `retry_of` → `abandonment`

Existing documents containing YAML aliases retain their authored field order: anchor/alias bindings
take precedence over canonical ordering. Update boundaries above govern field preservation.

| Field | Required | Written by | Notes |
|-------|----------|-----------|-------|
| `name` | yes | `prospec change story` (create) | change dir name (kebab-case) |
| `created_at` | yes | `prospec change story` (create) | full ISO 8601 |
| `status` | yes | `prospec change plan/tasks/status` + `verify record` (S/A) + `archive` + `change abandon` | one of the lifecycle values (`_status-lifecycle.md`), forward-only |
| `scale` | no (defaults `standard`) | `prospec change scale`; `change auto-draft` (create) | one of the schema's `CHANGE_SCALES` values |
| `related_modules` | creation: yes; legacy: optional | `prospec change story` (`--related-module` or `--no-related-modules`); `change auto-draft` (attributed modules); `change related-modules` corrects it | bare module names |
| `description` | no | `prospec change story --description` | one line, plain text |
| `quality_log` | no | `prospec change log` (any station) + `verify record` (append) | gate trail — see below |
| `plan_directions` | no | `prospec change direction` | Ordered requests and answers, separate from quality results and retries. |
| `review_provenance` | no | `prospec check --record-review` at review | machine-written baseline |
| `test_provenance` | no | `prospec check --record-tests` at verify | machine-written test baseline — see below |
| `test_attempt` | no | `prospec check --record-tests` | latest attempt, including running and uncertified outcomes |
| `delta_spec_provenance` | no | `prospec check --record-review` | delta-spec baseline |
| `issue` | no | `prospec change story --issue`, `prospec change auto-draft --issue` | external-tracker registration — see below |
| `acceptance` | no | `prospec change story` (`--freeze-scenarios`, `--amend-scenarios`) | versioned acceptance baseline — see below |

### `related_modules` — explicit scope declaration

Absent means unknown; `[]` declares no related modules; a non-empty list declares scope. Use `prospec change related-modules <modules...> --change <name>` or `prospec change related-modules --change <name> --no-related-modules` for replacement with known names; no reason or history. Never hand-edit metadata.yaml.

### `acceptance` — versioned acceptance baseline

CLI-owned `acceptance:` (`AcceptanceBaselineSchema`, see `prospec change story --help`).
- **Pending**: Without a frozen revision, plan (quick: tasks) is blocked.
- **Freeze**: After writing scenarios, `prospec change story <name> --freeze-scenarios` sets `current_revision` and `revisions`.
- **Amend**: Append via `--amend-scenarios --reason "<text>" --expected-digest <sha256>`. Origin records whether capture happened at story. Late capture uses the current revision’s `captured_status` from `tasks` onward. With valid context and all REQs judged (nonempty) on standard/full, it caps S at A without spending a WARN.
- Both update baseline and `quality_log` atomically. Never hand-edit `metadata.yaml`.

### `test_provenance` — the recorded test run

```yaml
test_provenance:
  fingerprint_version: snapshot-v2
  scope: repository-inputs-v2
  attempt_id: example-run
  command: pnpm test              # argv, no shell
  exit_code: 0                    # also record failures
  digest: 3f9c…                   # tested inputs
  date: 2026-07-28                # bare ISO 8601 date
```

Required runs fail `test-provenance` when missing, stale or nonzero. It is **not** part of `metadata-completeness`'s required-field floor.

### `test_attempt` — latest invocation

```yaml
test_attempt:
  id: example-run
  outcome: passed                 # running | passed | failed | unprovable | timeout | unavailable
  before_digest: 3f9c…
  after_digest: 3f9c…
  exit_code: 0                    # absent when no exit was observed
```

The CLI prewrites running. PASS requires provable equal before/after snapshots linked by attempt_id to the latest passed attempt. Nonzero test_provenance survives later unavailable/timeout/unprovable attempts. Review also carries fingerprint_version/scope. Revalidate legacy, unknown or changed identities. Reuse preserves records.

### Knowledge-exclusion test identity

Unless `test_evidence.exclude_knowledge: false`, repository scope gives `test_attempt` and `test_provenance`:

```yaml
fingerprint_version: test-inputs-v1
scope: repository-inputs-without-knowledge-v1
test_policy:
  version: 1
  excluded_path: prospec/ai-knowledge
```

Only tests exclude this resolved project-relative path.

With `test_evidence.scope: change`, review (`change-review-v1`) and tests (`change-test-v1`) use `change-inputs-v1` and `scope_digest`. Proven test captures add `test_policy: {version: 2, scope_digest: <same digest>}`. Running markers carry no digest.

### Scoped test tier

`prospec check --record-tests --scoped` runs `test_evidence.scoped_command` and writes `tier: scoped` on `test_attempt` and on any `test_provenance` it writes. A full run writes no `tier`; an absent `tier` is a full run. Only `prospec review merge` accepts scoped evidence — `change status implemented`, `test-provenance` and verify require a full run; any other `tier` value is accepted by no gate.

### `issue` — the external-tracker registration

```yaml
issue: "#412"                     # quoted: unquoted, `#` opens a YAML comment
```

The external tracker item, registered at scaffold time by `prospec change story --issue <ref>`. Its **format is never validated**: `#412`, a URL and another tracker's id (`ABC-123`) are valid. No API is called; existence/open status is not checked.

- A value opening with `#` is quoted by the serializer because it otherwise becomes a YAML comment.
- Absent means unregistered: never an empty string or `null`. Blank/whitespace-only input also reads as unregistered.
- Runs of whitespace collapse to one space, including line breaks: a safety measure, not a shape judgement. Status and the committed archive summary print this value; embedded lines could forge a `##` heading or `- **Quality Grade**:` row.

Registration is optional, outside the required-field floor and enforced by no drift check. It names the external item, never another change. Tracker mapping and closure conventions belong in the project's contributor docs; status and archive summaries print the reference when present.

## `plan_directions`

`request` records `request_id`, `scope`, `new_decision`, `scale`, `acceptance_digest`, `comparison_digest` and `recommended_option`. An `answer` links `selected_option` and `note` by `request_id`. Only the latest request and matching answer can authorize a plan. Neither event changes `quality_log` or `decision.json`.

## `quality_log` entry shape

Each entry requires `skill`, `date`, `result` and `warnings`.

```yaml
quality_log:
  - skill: prospec-review
    date: 2026-07-13
    result: WARN
    warnings:
      - "one finding per array item"
    criticals_found: 0
    criticals_fixed: 0
    majors: 1
  - skill: prospec-plan
    date: 2026-07-13
    result: FAIL
    warnings:
      - "reuse: existing owner bypassed"
    verifier_verdict: FLAWS
    audited_option: option-a
    audited_plan_digest: 9b1e…
    verifier_kind: full
  - skill: prospec-plan
    date: 2026-07-14
    result: PASS
    warnings: []
    signoff_option: option-a
    signoff_plan_digest: 9b1e…
  - skill: prospec-verify
    date: 2026-07-13
    result: PASS
    warnings: []
    grade: S
    dimensions:
      - name: task-completion
        result: PASS
        adjudicator: machine
      - name: tests
        result: PASS
        adjudicator: machine
      - name: delta-spec-compliance
        result: WARN
        adjudicator: judgment
        graded_by: fresh-subagent
        executor: "strongest-tier model, fresh subagent"
```

- **`result` is always the gate three-state `PASS` / `WARN` / `FAIL`.** The `prospec-verify`
  quality grade (`S`/`A`/`B`/`C`/`D`) is written to the separate `grade` key and is **never in
  `result`** — `result: A` is malformed.
- **A `dimensions` entry's `result` has a wider vocabulary than the gate's**: `PASS` / `WARN` /
  `FAIL` / `not-applicable` / `not-adjudicated`. Any dimension that does not apply to the change is
  recorded `not-applicable` — never omitted and never `PASS`, so an unchecked dimension stays
  distinguishable from a passed one. This covers every skip reason, not just scale: no delta-spec
  under `quick`, no tasks.md under `backfill`, the design dimension with no or a `none` Design Source, and the
  knowledge dimension when no Knowledge base exists. `not-adjudicated` is the **different** case
  where the dimension applies but its machine adjudicator could not run (drift engine unavailable, or
  its check `skipped`) — "no verdict", not "moot". Both are valid **only** here, never as the
  entry-level `result`.
- **`adjudicator`** (optional, verify only) records who decided the dimension: `machine` for the
  engine-adjudicated ones (task completion, knowledge, tests) and `judgment` for the ones a
  fresh-context reviewer grades. Absent on entries written before the field existed.
- **`graded_by` / `executor`** (optional, judgment dimensions only) record the grading
  context, so a PASS is attributable. `graded_by` is `fresh-subagent` or `in-session` — required for a
  judgment dimension at the `verify record` write path (refused when absent), but optional at the
  schema level so machine dimensions and pre-existing entries stay valid; `in-session` mechanically
  caps the grade below S. `executor` is a free-string self-report (model / harness) — optional and
  non-blocking; it is recorded so a per-executor statistic can be aggregated later, and no station
  consumes it yet. prospec detects no model: both are self-declared.
- **`verifier_verdict`** (plan/tasks) comes only from `prospec change log --verifier-report`. A stamped `PASS`/`WARN` supersedes `FLAWS` (`result: FAIL`). Exit Gate notes never count. Legacy unstamped `Manual override:` WARNs cannot unlock pending escalation. New grants require an explicit composed WARN with a human reason for the current event and station. Report warnings grant nothing.
- **`audited_option`** / **`audited_plan_digest`** (plan only) are stamped by the same sink: the
  audited candidate (authorized selection or autonomous recommendation) and plan.md + delta-spec.md version. The `direction` report field links authorized audits to the request, choice, hashes and outstanding corrections.
- **`verifier_kind`** (plan and tasks) marks `full` or `confirmation`. The same sink owns `mandatory` outside `direction` and `verifier_resolution` (prior `attempt_id` and developer `reason`). A legacy stamped plan report without it counts as `full` for statistics only and cannot anchor a confirmation.
- **`signoff_option`** (plan only) is written solely by `prospec change log --signoff` — the human's
  version signature for a candidate (`option-a` | `option-b` | `option-c` | `hybrid`) or single standard `plan` —
  with **`signoff_plan_digest`**, the plan version signed. Without direction history a valid legacy signature
  releases the plan pause while no later verifier entry follows it and the plan is unchanged. It
  neither counts as a verifier result nor hides an unresolved WARN.
- Verify's optional `advisories` (strings) lists unrelated Knowledge and eligible late capture outside the warning budget. See `verify.md`. Preserve legacy extensions.
- `warnings` is always present (use `[]` when none); each entry is one string.
- Omit the optional keys entirely when they do not apply — do not write them as `null`/empty.

## Escalation Ledger (CLI-Owned)

`quality_log` is the sole ledger: dedicated `prospec-escalation` entries carry
`escalation.kind` trigger / resolve / override / consume, an event and station binding,
and (for grants) reason, grant ID and the consuming attempt. Station sinks own
`attempt_id` and `accepted` receipts. Never hand-author these fields or counters.
`status`, verify and archive retain lifetime reasons and usage after later PASS;
legacy incomplete coverage is disclosed, not guessed.

## Premise Contract Version

`premise_version: 1` is written by new-story scaffolding, including auto-draft. The editable declaration lives in proposal.md's `## Premise` (see proposal-format). New standard/full changes require a ready declaration before advancing; quick/backfill are exempt. An absent version identifies a legacy change and stays admissible with a limitation; malformed/unknown versions and unreadable metadata refuse. Version declaration and verification are separate: the CLI checks structure and does not authenticate evidence.
