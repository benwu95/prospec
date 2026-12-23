## US-5: Verify Implementation Compliance [P0]

As a developer using Prospec,
I want to run a comprehensive verification after implementation to confirm spec compliance, Constitution adherence, and Knowledge consistency,
so that quality is assured before archiving.

**Acceptance Scenarios:**
- WHEN running `/prospec-verify` THEN compare Feature Spec requirements against ai-knowledge descriptions, and assess Spec Health
- WHEN each applicable requirement is assessed THEN show its PASS/WARN/FAIL or justified not-applicable verdict with checkable evidence; missing judgments are listed as not-adjudicated
- WHEN the proposal declares a Design Source other than `none` THEN additionally grade the implementation's conformance to that source; with `none` or no Design Source the design dimension is not-applicable
- WHEN a dimension has a mechanical oracle (task completion, Knowledge, tests) THEN its verdict is the `prospec check` engine's current assessment, adopted verbatim; saved reports are display artifacts — the agent interprets and narrates it but never re-grades it
- WHEN a dimension has no mechanical oracle (delta-spec compliance, design conformance) THEN it is graded in fresh context by a reviewer that does not share the implementation's context, and a harness that cannot provide independent grading must disclose in-session grading and its mechanical cap below S
- WHEN preparing the final verification THEN finish all effective-input edits, including Knowledge and count sync, before recording tests and grading; a later content-equivalent commit preserves the resulting evidence
- WHEN required live input observations cannot be proven THEN verify recording refuses before writing
- WHEN a verified change receives a lower grade THEN only a drop below the S/A threshold (B/C/D) blocks archive on grade grounds, and its status stays verified
- WHEN a machine check cannot run THEN its dimension is reported `not-adjudicated` (never PASS), grade S becomes unreachable, and that WARN counts against grade A's budget like any other

- WHEN standard/full or backfill spec compliance is graded THEN bind per-REQ judgments to the prepared specification, frozen scenarios, actual test_attempt and code context
- WHEN an original baseline is absent or late-captured THEN disclose the gap with one dimension-level warning, preserve actual FAIL/WARN results, and make S unreachable; quick keeps 2/5 not-applicable

### Behavior Specifications

#### REQ-TEMPLATES-034: Verify Skill Knowledge↔Implementation Consistency
Verification 4/5 uses the live Verify Knowledge decision in REQ-SERVICES-136 with freshness and README facts from REQ-LIB-015.
- WHEN triggered, THEN adopt the CLI decision, retain affected lag and report advisory modules separately. Semantic observations may supplement the verdict without overturning it.
- WHEN reporting the result, THEN cite `structural.knowledge_health` and name modules needing Knowledge review, updates or confirmation before final validation
- WHEN a permanent Feature Spec lags an un-archived change, THEN informational only (graduates at /prospec-archive) — not drift, does not affect grade
- WHEN an already-archived capability regresses or Feature Spec Health (Density/Freshness/Consistency) degrades, THEN informational signal for the developer, not grade-blocking

#### REQ-TEMPLATES-045: Verify Knowledge Staleness Detection
Verify cites the engine's Knowledge freshness and coverage facts. Knowledge inputs are prepared at the implement exit as described by REQ-TEMPLATES-129; verify does not synchronize Knowledge itself.
- WHEN a change's Knowledge needs updating or confirmation at verify, THEN name the affected modules in the 4/5 result and leave the synchronization to the knowledge-update station — routed by `prospec status` for a knowledge-sync gap (REQ-LIB-035), run manually for a README gap no such fact records
- WHEN the live assessment is available, THEN adopt REQ-SERVICES-136 without re-grading or relaying advisory items as warnings. Unavailable checks keep their not-adjudicated warning and required evidence can still block recording.

#### REQ-TEMPLATES-063: Verify Grades Constitution by Severity
verify Verification 3/5 reports by RFC-2119 severity grading of rules; the grade vocabulary stays PASS/WARN/FAIL (no fourth state added). The rule list and severities are taken from the report's `structural.constitution.rules[]` inventory — never re-derived or re-assigned. A rule that declares `check: <id>[; covers: <scope>]` has its declared scope's verdict filled by the CLI from the report and the grader may only add a WARN on top; the grader writes statements only for rules with no `check:` and for the uncovered part of declared rules. The audit still accounts for every principle: statement count must be ≥ (rules with no `check:`) + (declared rules carrying a `covers:` clause), so no principle is silently skipped.
- WHEN a principle carries `[MUST]`/`[SHOULD]`/`[MAY]`, THEN map a violation MUST→FAIL, SHOULD→WARN, MAY→informational (does not affect grade)
- WHEN a rule declares a `check_id` resolvable in the report, THEN its machine verdict is taken from that check and a grader verdict may only add a WARN, never flip the machine PASS/FAIL
- WHEN the 3/5 audit is rendered, THEN each verdict is PASS/WARN/FAIL with no 1–5 score attached, and a PASS carries checkable evidence (a file, command, or REQ id)
- WHEN the Constitution is free-text without severity tags, THEN fall back to judgment-based PASS/WARN/FAIL (backward-compatible)

#### REQ-TEMPLATES-153: [Verify dimension adjudication split + two-ledger grade]
`prospec-verify` labels every dimension with its adjudicator — `[machine]` for 1/5, 4/5, 5/5, `[judgment]` for 2/5 and 6, `[mixed]` for 3/5 — and states the division once in `## Key Difference from Other Skills`. A machine dimension's verdict is the engine's, adopted verbatim; the NEVER list forbids overturning it and forbids reporting `not-adjudicated` as PASS. The report presents the two ledgers separately before the merged grade, and the grade itself is computed by `prospec verify record` from the same decision table rather than by hand. The contract tests (`skill-format.test.ts`) covering the Grade A's WARN budget text must be resilient to semantic rewrites (such as `at most two WARNs` instead of `≤ 2 WARN`).
- WHEN a machine dimension FAILs, THEN the grade is capped below S/A no matter how the narrative reads, and no number of judgment PASSes offsets it
- WHEN a machine check honestly skips, THEN the dimension is `not-adjudicated`, grade S is unreachable, and that WARN consumes grade A's budget like any other — every WARN counts, because the CLI is a required file: an unreachable engine is a probe STOP, not a gradable state
- WHEN `quality_log` is written, THEN each `dimensions[]` entry carries its `adjudicator`
- WHEN the NEVER list names the source of machine verdicts, THEN it identifies the CLI live assessment rather than a persisted report

#### REQ-TEMPLATES-154: Verify 5/5 and 3/5 consume the new engine facts
Core Workflow **Step 0**, after the Entry Gate and final Knowledge/count sync, follows the path REQ-TEMPLATES-284 renders: on the assessment path, read the current target-specific certified reuse diagnostics from `prospec check --json`; compatible successful reuse preserves the original run, while absent certification follows the existing `prospec check --record-tests` path and refreshes the report afterward. On the direct-execution path, take that real-execution path without the assessment. Explicit `--record-tests` does not reuse certified evidence; when it reports `busy` it ran nothing, and the skill directs re-running it before the report is read. 5/5 is adjudicated by the `test-provenance` check; 3/5 audits against `structural.constitution.rules[]`, and for each rule declaring a `check_id` resolvable in the report the CLI fills that rule's machine verdict into the sub-ledger, leaving the grader to audit only rules with no `check:` and the uncovered part of declared rules.
- WHEN the recorded run failed, THEN 5/5 is FAIL and may not be re-graded as a WARN; under `scale: backfill` a *missing* run stays informational but a recorded non-zero exit is never suppressed
- WHEN no test command resolves and there is no known non-zero failure, THEN the check `skipped` makes 5/5 `not-adjudicated` with `tech_stack.test_command` named as the fix
- WHEN a principle's inventory severity is `null`, THEN grade it by judgment (backward-compatible with a free-text Constitution)
- WHEN a rule declares a `check_id` resolvable in the report, THEN 3/5 fills its machine verdict from that check and the grader may only add a WARN
- WHEN an equivalent commit is the only subsequent operation and certified reuse applies, THEN preserve valid test evidence instead of automatically rerunning the suite; WHEN final sync or any other effective input changes, THEN perform the needed validation again before presenting the final S/A result
- WHEN Knowledge-only changes leave compatible test evidence, THEN reuse does not waive document review, full verification-context freshness, Knowledge checks or project-defined pre-merge CI; carry the original run information and shared reuse reason into the test result.
- WHEN verify Step 0 prepares evidence validation or a new test record, THEN it first instructs adding newly created intended files with git add; this host-neutral and language-neutral instruction precedes both the certified-reuse check and any record-tests path, and deleting it turns the section-scoped contract red
- WHEN change scope is enabled, THEN verify uses the current enumerated target’s certified full-suite reuse payload and reports its scope. Missing, skipped, exempt or incompatible evidence cannot authorize omission. Preserve full grading context, Knowledge and CI checks.

#### REQ-TEMPLATES-155: Verify 2/5 and 6 self-verification is a mechanical grade cap
Both judgment dimensions are graded by an independent reviewer that does not share the implementation's context — a grader that just implemented the change validates its own reasoning, not the change against the spec. The skill SHOULD route the grading of 2/5 and 6 to the harness's strongest available model / agent tier (named abstractly, never a specific model or harness). The degraded path offers a fresh single-pass review or the harness's own reviewer command only when `delegation-protocol.md` lets it be ticketed (REQ-TEMPLATES-238), and otherwise 2/5 grades in-session; grading in-session is recorded honestly as `graded_by: in-session`, which `prospec verify record` treats as a mechanical grade cap — S becomes unattainable and the output states the remedy — rather than a mere disclosure WARN; the NEVER list forbids grading them silently in-session. Whether the harness can provide fresh context is not the skill's judgment: 2/5's harness section renders from the shared `harness-capabilities` partial against the sync-resolved capability flags, with verify supplying only its own degraded action, and dimension 6 cross-references 2/5 instead of restating it.
- WHEN `scale: quick`, THEN 2/5 stays `not-applicable` — neither the mechanization nor the fresh-context requirement turns it into a FAIL
- WHEN 2/5 is rendered, THEN its harness wording comes from the shared partial, not from verify-specific capability prose
- WHEN no fresh context is available, THEN 2/5 is graded in-session, recorded as `graded_by: in-session`, and the resulting mechanical grade cap (S unattainable) with its remedy is disclosed
- WHEN dimension 6 degrades, THEN it points at 2/5's disclosure rather than carrying a second copy
- WHEN the skill routes the judgment grading, THEN it names the strongest available tier abstractly and contains no specific model or harness name
- WHEN either judgment grader returns a payload path or verbal completion claim, THEN the orchestrator MUST have ticketed it before its spawn and MUST receive it through `prospec change delegate` per its own `references/delegation-protocol.md` — a physical non-empty file valid against the documented `JudgmentDimensionsInputSchema` fields, a bounded wait — using the disclosed degraded path only after terminal failure; it MUST NEVER fabricate dimensions or a PASS
- WHEN delegating spec-compliance grading, THEN supply the prepared context containing the spec, frozen scenarios and actual test_attempt summary together with code; require per-REQ items and context_id, and disclose original-baseline/context gaps without inventing evidence

#### REQ-TEMPLATES-156: review / verify division of labour stated once
`/prospec-review` is open-ended defect discovery (unbounded search, necessarily probabilistic); `/prospec-verify` is closed-ended contract checking (bounded comparison, mechanical wherever an oracle exists). The statement lives **only** in `prospec-verify`; `prospec-review` keeps a one-line pointer and its own major→WARN contract, and its spec-architecture lens covers REQ *contradiction* while completeness stays verify's 2/5.
- WHEN the two skill templates are rendered, THEN the boundary statement occurs exactly once across both (contract-asserted, mutation-verified)

#### REQ-TEMPLATES-157: metadata-format reference documents the grading-context fields
`references/drift-report-format` documents the two check ids, the `structural.constitution` section including the `check_id`/`coverage`/`stations` fields on `structural.constitution.rules[]` and the `**Verify**:` declaration grammar (`check: <id>`, `covers: <scope>`, `stations: <s1>, <s2> | all` over the `SDD_STATIONS` vocabulary); `references/metadata-format` places `test_provenance` in the canonical field order and records the dimension vocabulary — `adjudicator`, plus the judgment-dimension grading-context fields `graded_by` (`fresh-subagent`|`in-session`) and `executor`; `init/status-lifecycle.md.hbs` and `prospec/ai-knowledge/_status-lifecycle.md` both state that the `implemented → verified` gate's machine dimensions are engine-adjudicated.
- WHEN the reference lists check ids, THEN the set is machine-pinned to `DRIFT_CHECK_IDS`, not hand-listed
- WHEN the reference documents `structural.constitution.rules[]`, THEN it lists `check_id`/`coverage` and a contract test derives the expected key set from the Zod schema rather than a hand-written list
- WHEN either lifecycle copy is edited, THEN both state the same gate semantics, and the `§What each gate checks` section is byte-identical across the two copies (the contract test pins exactly that section; other sections may differ in wording)
- WHEN the reference documents a judgment dimension, THEN it lists `graded_by`/`executor` alongside `adjudicator` and names no `spend`
- WHEN the reference documents `stations`, THEN it states the clause grammar, that `stations:` is a reserved word on the `**Verify**:` line, the `SDD_STATIONS` vocabulary, that a list containing `all` means every station, and that an absent clause means undeclared
- WHEN summarizing knowledge-health, THEN the reference points to its detailed freshness fields without reducing the check to README git timestamps

#### REQ-TESTS-057: Report contract, skill contract and CLI integration tests
The frozen check registry keeps its unsorted literal assertion and its skipped-never-PASS coverage derived from `DRIFT_CHECK_IDS.length`; section-scoped verify-template assertions cover the adjudicator labels, the `not-adjudicated` contract, the statement rule (a statement for every rule with no `check:`, every declared `covers:` gap, and every not-adjudicated declared rule), the machine sub-ledger contract (a declared rule's verdict is CLI-filled and a grader verdict may only add a WARN), the complete WARN budget with no engine-unavailability exemption, and the removal of the 1–5 score prose; a `check_id` legality contract pins every declared id to `DRIFT_CHECK_IDS` (no pnpm/CI gate is a legal declaration); prose pins are wrap-independent; unit coverage exercises the constitution-audit fill / add-WARN-only / requiredStatements set (including the covers-and-not-adjudicated dedup) paths, the verify-record set-based refusal naming the missing rule and the flag-form actionable message, and the backward-compatible no-`check:` path; e2e pins the default init Constitution (no declarations) running the unchanged audit path.
- WHEN a check id is appended to the registry, THEN the skipped-never-PASS assertion covers it without being edited

---

#### REQ-TYPES-102: JudgmentDimensionInput carries a per-rule constitution audit
`JudgmentDimensionInputSchema` gains an optional `constitution_rules: [{ name, result, statement?, applicability? }]` array, meaningful only for the `constitution` dimension, so the grader relays a per-rule Constitution verdict through the existing `--dimensions` payload rather than a second contract.
- WHEN `constitution_rules` is omitted, THEN the payload still validates (backward-compatible)
- WHEN a non-`constitution` dimension carries `constitution_rules`, THEN the schema refuses it
- WHEN an entry is present, THEN its `result` is a `DIMENSION_RESULTS` value and `statement` is an optional string
- WHEN applicability is supplied, THEN its only value is pre-existing-code, its raw result is FAIL or WARN and its statement is non-whitespace; omission leaves the rule applicable. This is judgment input, not a metadata field.
- WHEN debt applicability reaches verification, THEN proven-backfill eligibility and complete unique current-rule coverage are required by REQ-SERVICES-113; raw verdicts are preserved.

---

#### REQ-LIB-083: constitution-audit pure engine (fill / anti-flip / requiredStatements)
`lib/constitution-audit.ts` is a pure engine: `auditConstitution({ rules, resolveStatus, graderEntries })` fills each declared rule's machine verdict from the report via the injected `resolveStatus` mapped through the shared `mapCheckStatusToVerdict` (`lib/change-gate`, the one source both the machine-dimension ledger and this sub-ledger read), records a `skipped`/`unprovable` check as `not-adjudicated` (never PASS), permits a grader entry on a declared rule to hold only its machine result or (when the machine result is PASS) a WARN, and returns `requiredStatements` — the de-duplicated set of rule names the grader must each write a statement for (rules with no `check_id`, declared rules carrying a `covers:` clause, and declared rules whose check is not-adjudicated). It exposes `isLegalCheckId` (a member of `DRIFT_CHECK_IDS`).
- WHEN a declared rule's `check_id` resolves in the report, THEN its machine verdict is taken from `resolveStatus` (mapped by `mapCheckStatusToVerdict`), never from the grader
- WHEN a declared rule's check is skipped or unprovable, THEN the rule is `not-adjudicated` (never PASS) and is in `requiredStatements`
- WHEN a grader entry for a declared rule holds a result other than the machine result or a WARN over a machine PASS, THEN the engine reports a violation; adding a WARN over a machine PASS does not
- WHEN a rule qualifies for `requiredStatements` on several counts (a `covers:` gap that is also not-adjudicated), THEN it appears exactly once
- WHEN `isLegalCheckId` is called, THEN a `DRIFT_CHECK_IDS` member is legal and anything else — including a pnpm/CI gate — is not

---

#### REQ-SERVICES-113: verify record folds in the constitution machine sub-ledger
`verify record` reads `constitution_rules` from the `--dimensions` payload through the existing refusal path and audits them with `lib/constitution-audit`, injecting a single `resolveStatus = adjudicateChangeCheck(report, checkId, changeName).status` (which already encapsulates each check's scope and its skipped pass-through) and mapping machine dimensions through the same `mapCheckStatusToVerdict`; a reported violation, or any `requiredStatements` rule lacking a non-empty statement, refuses before any write and names the missing rules, and applicable raw rule verdicts floor the constitution dimension per rule via Gate D1, with evidenced debt applicability assessed separately from raw audit.
- WHEN a grader entry flips a declared rule's machine verdict, THEN recording refuses before any write
- WHEN a rule in `requiredStatements` has no non-empty statement, THEN recording refuses before any write naming that rule
- WHEN the grader uses the flag form while the Constitution declares checks, THEN the refusal points to the `--dimensions` file form as the way to supply per-rule statements
- WHEN an old payload still carries `score`, THEN it is accepted and `score` is ignored
- WHEN the Constitution declares no check and no debt applicability is supplied, THEN the existing judgment path remains, with aggregate FAIL participating in grading
- WHEN any rule claims pre-existing-code applicability, THEN require scale backfill, backfill-draft.md, complete unique known Constitution rule coverage and a nonempty statement for each claimed debt; refuse invalid claims before writing.
- WHEN a claim has a raw FAIL/WARN solely for unchanged code debt and its current artifact obligations pass, THEN omit only that rule from the effective floor and its debt-only warning budget, keeping its raw result, statement and machine ledger in verify.md; the grader is responsible for that scope judgment.
- WHEN a rule is unclassified, applies to current artifacts, is mixed in scope, or remains not-adjudicated, THEN it is not exempted by the debt policy; applicable machine and judgment rule results retain their floor.
- WHEN a grader rule result is WARN or FAIL for a rule whose inventory severity is MAY, THEN it sets no per-rule floor: a MAY violation is an informational note that does not affect the grade, at every scale.
- WHEN an aggregate constitution FAIL is supplied, THEN it remains grade-bearing, including through legacy flags; a debt-only structured aggregate PASS must still satisfy every applicable floor and the independent constitution-severity floor.
- WHEN the change is a proven backfill, THEN preserve actual tests FAIL, baseline gaps, the original task not-applicable policy and the in-session grade cap; tests use test-provenance rather than a dimension-wide grade exclusion.

---

#### REQ-TYPES-104: Per-requirement judgments and context contract
JudgmentDimensionInputSchema supports optional items, context_id and scenario_findings only on delta-spec-compliance, alongside a versioned VerificationContext projection contract.
- WHEN items are supplied, THEN each has req_id, result, evidence_kind (executable, document, or architecture), optional evidence and optional repro; PASS, WARN and FAIL require non-whitespace evidence and executable PASS/FAIL require non-whitespace repro
- WHEN a document or architecture item has checkable evidence, THEN repro is optional and no executable reproduction is fabricated; not-applicable requires an evidence justification and not-adjudicated may explain missing evidence
- WHEN scenario_findings are supplied, THEN each identifies a frozen scenario, zero or more affected REQ ids, a spec location, WARN/FAIL result, bounded summary, and non-empty evidence; an empty REQ list may describe a scenario omitted entirely from the spec
- WHEN the optional fields are absent, THEN legacy input still parses; when another dimension carries them, THEN parsing refuses
- WHEN new fields reach relay lines or artifact structure, THEN existing relayed-field ceilings and marker guards apply; VerificationContext is closed and context_id derives from its canonical input facts rather than timestamps

---

#### REQ-LIB-085: Requirement coverage and judgment floor
A pure requirement-assessment engine compares judgment items with the canonical delta entry set and derives coverage plus the minimum spec-compliance verdict. Delta entry parsing remains owned by iterateDeltaEntries, including fence handling shared with its existing callers.
- WHEN grading standard, full or backfill changes, THEN applicable identities are the formal ADDED, MODIFIED and REMOVED entries, excluding mentions and fenced examples; removed requirements assess the removal, and an empty or duplicate/invalid set cannot yield a vacuous PASS
- WHEN 2/5 applies and an item id is unknown or duplicated, THEN refuse the input. On applicable submissions, represent missing items as not-adjudicated.
- WHEN 2/5 applies, THEN a failing item or scenario finding imposes FAIL even with gaps. WARN outranks not-adjudicated, which outranks PASS.
- WHEN 2/5 applies and an aggregate falls below an item or finding FAIL/WARN, THEN refuse it. Missing coverage may normalize PASS to not-adjudicated.
- WHEN a standard or full change has a current revision captured at tasks or later, valid context and a nonempty requirement set with every item adjudicated, THEN preserve actual judgments, disclose late capture as advisory and cap S at A without consuming warning budget.
- WHEN 2/5 applies and coverage, context or baseline is missing or unadjudicated or a late capture does not qualify, THEN preserve a single dimension-level gap warning. Keep backfill limitations and substantive floors.
- WHEN the current revision was captured at story or plan, THEN it is a pre-implementation baseline that adds no baseline gap, whatever its recorded origin or amendment reason, so a legacy plan revision recorded as late-capture is graded the same way on a re-run verify without a metadata edit
- WHEN scale is quick, THEN delta-spec-compliance remains not-applicable, no synthetic REQ set is created, and proposal/scenario/test information is informational

---

#### REQ-SERVICES-115: Deterministic verification context projection
prospec verify context --change writes a deterministic verify-context.json projection inside that change, without running tests or changing metadata/status. Its preparation and verify record both call the same assessVerificationContext read/build/recheck owner, which reuses existing config, metadata, delta parsing, snapshot and test-evidence owners rather than introducing a new source of truth; record never invokes the projection-writing service to validate it.
- WHEN context is prepared, THEN it carries the change and scale, specification source/content/digest and applicable REQ ids, proposal identity, frozen revision/scenarios or an explicit unavailable state, proposal mismatch, actual test_attempt/provenance/freshness facts, repository snapshot identity, and a canonical context_id
- WHEN test evidence is missing, running, stale, failed or skipped, THEN the summary follows the existing assessment mapping without claiming PASS. Preserve legacy repository output and omit an unobserved exit code in change mode; required unreadable or unprovable sources refuse preparation
- WHEN input observations change during preparation, THEN no new context is written; identical stable inputs produce identical context bytes
- WHEN the grader returns context_id, THEN verify record checks the saved projection integrity and freshly reconstructed facts, and rechecks all artifact and repository identities before the first write; a mismatch refuses without writes
- WHEN legacy input omits context_id, THEN no per-REQ PASS credit is inferred from it, missing adjudication is disclosed, and any explicit FAIL is retained
- WHEN a semantic deviation finding references a valid frozen scenario, THEN recording validates its references and persists the grader judgment; hashes and textual mismatch alone never assert semantic failure
- WHEN change scope applies, THEN project the target evidence scope and test decision into context and recheck them while keeping the complete repository snapshot in context_id. Reusing a test run cannot validate an outdated grading context.

---

#### REQ-TEMPLATES-235: Spec compliance fixed inputs and per-REQ evidence
Verify dimension 2/5 receives the specification, frozen acceptance scenarios and the Step 0 test_attempt summary from a prepared context, together with code and the shared judgment contract. It grades each applicable requirement and reports semantic deviation against the frozen baseline.
- WHEN standard/full or backfill 2/5 runs, THEN the fresh grader receives the prepared context and emits context_id, items and scenario_findings, using the existing receipt protocol and honest in-session degradation where necessary
- WHEN scale is quick, THEN proposal, baseline and test summary are informational and 2/5 remains not-applicable; backfill never fabricates an original pre-implementation story baseline
- WHEN a requirement is executable, THEN the contract asks for reproducible evidence; document/architecture requirements may cite file:line, inspection commands or test names without fabricated execution
- WHEN the template renders, THEN the generic New files exist / Modified files contain expected changes / API endpoints match / Type definitions are complete checklist is absent from 2/5
- WHEN verify is presented for Tastemaker inspection, THEN the output identifies missing adjudications, baseline limitations and deviation findings with verify.md anchors rather than hiding them inside an aggregate PASS

---

#### REQ-TESTS-123: Frozen acceptance and per-REQ verification regression suite
Tests cover acceptance capture, amendment, prepared-context freshness, per-requirement evidence, grade floors and compatibility through the existing test framework.
- WHEN unit tests run, THEN positive and negative cases cover canonical CRLF parsing, placeholders, duplicate identities, revision chain validation, expected-digest/no-op/terminal-status mutations, story capture followed by an implemented amendment with current-revision late-capture grading, the pre-implementation boundary for every change status, amendments differing only in reason, PASS evidence, executable repro and document/architecture exceptions
- WHEN service/integration tests run, THEN they exercise legacy, quick and backfill, a plan amendment graded S, a tasks amendment graded at most A, a legacy plan revision recorded as late-capture re-verified as pre-implementation, missing items plus FAIL, dimension-level WARN budgeting, marker injection, refusal byte identity, metadata-write failure and evidence-write partial failure
- WHEN grader-to-record or prewrite inputs change, THEN tests independently mutate baseline, spec, proposal, context, test_attempt and code snapshot and assert stale judgments are refused
- WHEN e2e runs, THEN a scenario/spec deviation reaches a dated verify report with both references and a finding; fixture graders submit structured judgments and do not claim a live model evaluation
- WHEN rendered contracts run, THEN they pin the three fixed evidence examples, fixed grader inputs, checklist removal, shared schema ownership and downstream neutrality; targeted mutations are asserted applied before checking they fail
- WHEN implementation is delivered, THEN Unit/Contract/integration/e2e and the repository standing lint, typecheck, coverage, counts, agents, knowledge and strict drift gates pass
- WHEN testing Verify advisories, THEN cover mixed, delta-only and unknown Knowledge scope, missing README, complete and incomplete late captures, separate grade caps, replay and report persistence, and the issue replay in REQ-SERVICES-136.

---

#### REQ-LIB-116: Shared Verify grading inputs
The Verify render context projects typed grading inputs and the status prerequisite used by verification.
- WHEN preparing grade guidance, THEN reuse the CLI warning budget, FAIL ceiling, warning-like results, self-verification cap, Knowledge scope, late-capture policy and grade advancement predicate.
- WHEN naming the statuses eligible for recording, THEN reuse the workflow admission rule's status set and leave actual write admission to the CLI.

---

#### REQ-TEMPLATES-281: Render Verify grade eligibility separately from admission
Verify sync renders grade guidance from the shared inputs while retaining evidence instructions, reference links and section order.
- WHEN explaining the grades, THEN render both count boundaries, the cost of not-adjudicated, the independent in-session and late-capture caps and the advisory rules from typed grading inputs.
- WHEN explaining status, THEN distinguish grade eligibility from recording prerequisites. A passing grade cannot skip implementation. A lower regrade retains verified status while blocking archive.

---

#### REQ-TESTS-165: Detect stale Verify guidance and synchronized grading faults
Check deployed Verify guidance against fresh rendering and retain independently authored grade and workflow examples.
- WHEN a threshold changes without synchronization, THEN the stale rendering fails comparison. When the incorrect threshold is synchronized, independent behavior expectations still fail.
- WHEN checking generated instructions, THEN cover supported hosts and existing budgets, record paired versions and changed excerpts, and keep ordinary generation and downstream use independent of Lean.

---

#### REQ-SERVICES-136: Separate Verify warnings from advisories
Verify separates provably unrelated Knowledge gaps and qualifying late captures from budgeted warnings while keeping repository checks and archive gates intact.
- WHEN attributing a live Knowledge WARN, THEN use the union of explicit related_modules and the shared archive delta classifier's modules. Keep affected stale or missing-README modules graded as WARN and disclose each provably unrelated gap with its module and reason as advisory. Only unrelated gaps yield a Knowledge PASS.
- WHEN scope is undeclared, attribution is unreliable or the warning cannot be fully accounted for, THEN retain the original verdict. Preserve skippages, refusals and independent Constitution rules.
- WHEN recording advisory items, THEN expose them separately in verify.md, the verify quality_log entry and CLI results, preserve old records and explicit warning inputs, recheck the inputs before writing and bind the disclosure to replay identity.
- WHEN replaying a fully judged late capture with valid context, three healthy affected modules, seventeen stale unrelated modules and only a P7 warning otherwise, THEN record one counted warning and grade A with both kinds of advisory. Three substantive warnings still yield B in the absence of failures.

---
