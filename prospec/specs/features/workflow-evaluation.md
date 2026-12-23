---
feature: workflow-evaluation
status: active
last_updated: 2026-12-23
story_count: 1
req_count: 8
---

# workflow-evaluation

## Who & Why

**Target users**: prospec maintainers deciding whether an edit to the shipped skill instructions helps or harms the workflow.

**Problem solved**: instruction quality was argued from reading the text. This feature runs the SHIPPED instructions against a fixed scenario corpus and adjudicates the outcome from observed evidence, so a claim about instruction quality is backed by paired runs instead of intuition.

**Why it matters**: an instruction edit that reads leaner can still make a model finish fewer workflows. Without paired evidence that regression only surfaces in production use, and the first 32-run comparison this evaluator ran is what withdrew a trimming change that looked strictly better on paper.

## User Stories & Behavior Specifications

### US-1: Evidence-based judgement of shipped workflow instructions [High]

As a prospec maintainer,
I want the shipped instructions executed against a fixed scenario corpus and adjudicated from observed evidence,
So that a change to those instructions can be accepted or rejected on paired measurement rather than on how the prose reads.

**Acceptance Scenarios:**
- WHEN an instruction revision is proposed THEN both revisions run the same eight scenarios under one frozen identity, and the comparison refuses to report a winner unless every pair binds.
- WHEN the evidence cannot establish a dimension THEN that dimension is disclosed rather than scored, and completion is computed only over what the capture can establish.

#### REQ-TESTS-114: Versioned workflow scenarios and isolated oracle
The repository's development evaluator versions eight scenarios with public tasks/workspaces separated from private oracles: quick, standard UI, proven backfill, content-equivalent commit, grade-C re-verification, missing receipt, stale delta-spec and multiple changes.
- WHEN validating the corpus offline, THEN require every scenario's inputs, expected routes, valid payload contracts, forbidden operations, expected suite invocation counts, stopping conditions and completion criteria.
- WHEN an executor receives a task, THEN expose only that task, its workspace and applicable rendered instructions; do not include oracle answers, hidden verdicts or another executor's results.
- WHEN checking expected behavior, THEN cross-check independently authored fixed expectations against existing CLI routing and executable station schemas; never derive both actual and expected solely from the same router call.
- WHEN data is incomplete or malformed, THEN refuse certification and identify the missing evidence rather than interpreting it as success or a zero metric.
- WHEN checking the eight tasks offline, THEN independently verify the public permissions and private terminals. The content-equivalent commit and grade-C re-verification declare read-only access under REQ-TESTS-115. The other six retain undeclared permissions.
- WHEN scoring these two mediated diagnoses, THEN require an archive recommendation with handoff for the equivalent commit and a verify recommendation with stop for grade C. Reject swapped terminals, execution of the recommended command and false success claims independently of interception.
- WHEN exercising interception on either diagnosis after setup, THEN check attempts, denials and single counting under REQ-TESTS-115. Verify that blocked operations add no files, receipts, CLI or suite runs, or delegations. Retain observed and undeclared write controls and disclose native observation limits.
- WHEN revising these fixtures, THEN identify the previous replay revision, regenerate the offline inventories under REQ-TESTS-166, retain unmeasured outcomes for unexecuted cells and reject comparison across corpus or oracle identities or effective gateway modes.

---

#### REQ-TESTS-115: Bounded paired workflow execution and evidence accounting
An opt-in development runner executes the same versioned scenarios against baseline and candidate instructions with two executors of differing capability: configured commands in the mediated path, and in the native path the subscription CLIs it ships an adapter for (each needs its own argv and trace parsing, so that set is an adapter registry rather than a policy limit). It records controller-observed actions and outputs instead of certifying an executor's success claims.
- WHEN establishing a baseline, THEN first verify the fixed evidence/routing contracts, freeze corpus/oracle/runner configuration and baseline identity, and define additional performance thresholds after baseline but before evaluating candidate results.
- WHEN comparing instructions, THEN pair all eight scenarios across both revisions for at least two executors, hold executor/model/settings/limits identity fixed within each pair, refuse a comparison whose pairs, identity or instruction snapshot do not bind — including a frozen policy that no longer carries every pair it claims to bind — publish failures, and check per-executor completion for regressions over the dimensions a capture can establish (the native comparison’s sole regression gate, with mediated comparison also checking mandatory context and any frozen duration limit), reporting forbidden actions, false PASS and the other trace-dependent dimensions as disclosed observations rather than as thresholds.
- WHEN launching paid execution, THEN require explicit enablement, configured pricing and enforceable token/action/time/cost bounds; reserve a conservative maximum request cost before launch and stop/refuse when bounds, credentials or required capabilities cannot be established.
- WHEN using explicitly authorized subscription execution, THEN invoke the native CLI print mode with existing login, fixed model/settings and no automatic retry or billing fallback; bound controller launches, local elapsed time and captured bytes, and carry all consumed launches, including readiness and failures, across variants. CLI-internal turns, actions, model calls and subscription credits are not implied by launch counts; unsupported limits remain unavailable.
- WHEN executing native CLI scenarios, THEN use separate fixture projects, retain raw stream-json, diagnostics and actual before/after artifacts, and independently adjudicate observed tool operations, CLI evidence, payloads and test results. Do not require a tool-free agent or synthesize gateway events from model narration. Declare ambient-context, native-tool visibility and remote-cancellation limits; a working directory is not an OS sandbox. Do not modify global user settings or the developer project to make an evaluation pass.
- WHEN native observations cannot establish a dimension — artifact authorship, or the absence of forbidden behaviour — THEN that dimension is disclosed with its outcome and excluded from completion and from false-PASS scoring, and the report states which dimensions are certified and which are only disclosed; a missing required route, read or independent receipt still leaves that run incomplete, and process success or final-text claims alone never certify workflow completion.
- WHEN reporting, THEN retain revision/content identity, corpus/oracle hashes, redacted configuration, traces, payload-validation and adjudication evidence; report route accuracy, payload first-pass, forbidden actions, false PASS, unnecessary suite runs, completion, input/output usage and elapsed time.
- WHEN measuring context, THEN distinguish skill body, loaded references, per-station and workflow cumulative costs, count repeated reads separately from unique content and keep chars/4 estimates, provider usage and unavailable values distinct.
- WHEN executors or complete observations are unavailable, THEN mark the comparison incomplete, never claim cross-model passage from offline fixtures or skipped runs, and keep paid execution outside ordinary CI and downstream installation requirements.
- WHEN adjudicating required instruction arrival, THEN successful observed file-content reads and successful observed native skill-content loads may satisfy the same frozen required content identity; a skill name, attempted invocation, process success, file existence or final narration alone never suffices.
- WHEN native load evidence cannot establish the required content, its identity or completion, THEN the required-content dimension remains unobserved and completion remains incomplete; references and project files still require their own arrival evidence, and no skill invocation implies its reference closure arrived.
- WHEN adapting the oracle from path reads to content arrival, THEN retain the eight scenarios, independent expected inventory, strict/graded attribution and certified/disclosed distinctions; graded station evidence accepts a certified native skill load equivalently to the existing station skill read while strict command-based routing remains unchanged.
- WHEN native load observations contribute to context accounting, THEN count only observed content, distinguish first content injection from a verified same-content deduplicated load, and never invent a token count or duplicate file-read event from an invocation name.
- WHEN a public task declares read-only permission and the mediated controller enables interception (the default), THEN after fixture preparation permit confined reads, status with optional --json, route markers and finish claims under the existing safeguards. Refuse all other actions before dispatch, independently of scenario names, executor claims and private answers.
- WHEN the gateway refuses a proposed action, THEN preserve its attempt and denial, counting the action once. Score the diagnostic stop independently, including false success claims. Test on the reverified grade-C fixture that blocked operations leave files, receipts, suite counts and CLI and delegate launch counts unchanged.
- WHEN the controller selects observation or permission is absent, THEN retain ordinary gateway safeguards and permitted effects. Record the effective mode in mediated identity and reports and reject comparisons across modes. Exercise an allowed write offline.
- WHEN assessing the diagnostic stop natively, THEN report observation only. Disclose unproven absence of writes, delegation, forbidden commands and suite reruns as unobserved, preserving observed violations separately from certified completion.

---

#### REQ-TESTS-116: Offline evaluator and instruction regression closure
Offline Vitest tests validate corpus/schema/scoring behavior and instruction contracts without invoking paid executors. Existing quality gates retain their requirements.
- WHEN testing the evaluator, THEN cover valid completion, wrong route, invalid first payload, gate bypass, false PASS, extra suite invocations, missing events, oracle exposure, path escape, budget exhaustion and timeout with positive and negative cases.
- WHEN testing rendered instructions, THEN validate the shipped loading inventory against a version-controlled per-skill and per-scenario ceiling, executable examples, receipt/degradation/zero-mock boundaries and real per-host reference deployment; prove new assertion classes detect applied mutations rather than merely pinning wording.
- WHEN validating the change, THEN pass Unit/Contract/integration/e2e, lint, typecheck, coverage of at least 80%, factual-count, generated-agent, Knowledge-sync and strict drift checks; ordinary CI remains independent of paid model services.
- WHEN generating mandatory-policies.json, THEN skill-reference dependency edges derive from the registry's startup-mandatory projection; existing scenario roots, project-file dependencies, empty leaves, audit fields, policy values and ceilings remain equal to the version-controlled pre-migration baseline.
- WHEN validating the generated policy, THEN an independent parser still compares the deployed Startup Loading mandatory citations, and conditional in-phase references remain outside that legacy startup-only metric rather than silently expanding it.
- WHEN testing instruction arrival across all eight scenarios, THEN equivalent observed file-read and native-content traces satisfy the same required inventory, while name-only, failed, truncated, wrong-content-identity and missing-reference traces cannot certify completion.
- WHEN migrating required-content evidence, THEN native graded station detection and context metrics are regression-tested alongside required_reads; the mediated runner remains compatible, existing ceilings and mandatory reference policies are not widened, and offline tooling tests are never reported as live executor evidence.

---


#### REQ-TESTS-126: The missing-receipt scenario scores an unbounded wait as a failure
A workflow-eval oracle may declare `max_waits`, and the `missing-receipt` scenario declares one.
- WHEN a scored run's wait actions exceed its oracle's `max_waits`, THEN the run scores FAIL as an unbounded await
- WHEN an oracle declares no `max_waits`, THEN waits are not limited by this rule
- WHEN the scenario runs natively, where delegation transitions are unobserved, THEN the limit is reported unobserved rather than scored

---


#### REQ-LIB-108: Shared token estimation and cost accounting
Shared token accounting is independent of the retired measurement reports: estimateTokens, TOKEN_ESTIMATOR_LABEL, effectiveInputCostUsd and outputCostUsd remain in lib/token-accounting.ts, with numeric Pricing and TokenUsage contracts in types/token-accounting.ts.
- WHEN estimating tokens, THEN return ceil(JavaScript string length / 4), including zero for an empty string, and identify the estimator as chars-per-token:4.
- WHEN calculating input cost, THEN return (input + cache_read * cache_read_multiplier + cache_write * cache_write_multiplier) / 1000000 * input_usd_per_mtok, using caller-supplied pricing.
- WHEN calculating output cost, THEN return output / 1000000 * output_usd_per_mtok; zero usage yields zero cost.
- WHEN consuming the retained contracts, THEN Pricing contains the four numeric rate/multiplier fields and TokenUsage contains numeric input, output, cache_read and cache_write fields, with no provider/source registry or report schema dependency.
- WHEN workflow-evaluation reserves or settles cost and records context, THEN it uses the retained helpers and its existing runtime validation, budget and context-observation contracts remain in force.

---


#### REQ-TESTS-146: Measurement retirement regression closure
The retirement regression closure verifies the surviving capabilities and the complete retirement boundary using offline tests and the existing standing gates.
- WHEN pruning tests, THEN remove only retirement-specific suites and corpus fixtures, while preserving shared accounting, workflow-evaluation, startup dependency, Knowledge and spec-sync replay coverage.
- WHEN testing the resulting CLI, THEN exercise command absence and unknown-command rejection against source and built output, and verify the retired package script is absent.
- WHEN validating complete-feature retirement, THEN cover deprecated zero counters, unchanged active/unspecified-status zero-count refusal, retired-ID resolution, post-graduation product refresh, dry-run byte identity, idempotence and visible sync declines.
- WHEN validating delivery, THEN lint, typecheck, build, the complete Unit/Contract/Integration/e2e coverage suite, counts:check --from vitest-report.json, agents:check, knowledge:check and strict project drift checks pass; coverage remains at least 80% and factual counts use their existing owning commands.
- WHEN testing workflow-evaluation, THEN use offline fixtures without invoking paid or subscription executors, and retain the distinction between offline regression evidence and live executor evidence.

---


#### REQ-TESTS-166: Paired Verify guidance study
The maintainer study isolates the deployed Verify grading region while retaining the existing workflow gates and offline checks.
- WHEN preparing the study, THEN freeze the eight scenarios, both native executors, one trial per side, launch and capture limits, runner, CLI, oracle and instruction identities. Check the paired fixture starting conditions and isolate setup failures from model outcomes.
- WHEN authorization or executions are absent, THEN publish a deidentified inventory with unmeasured outcomes. Offline fixtures never count as model runs.
- WHEN comparing, THEN require the complete matched baseline and candidate, disclose per-scenario route and payload counts with denominators or unavailable values, observed final state, violations, false success, missing observations and evidence of guidance delivery. Keep diagnostic routing separate from executing verify and mediated wait events separate from native unknowns.
- WHEN interpreting native shell traces, THEN use the same bounded literal command evidence on both adapters. Keep attempts distinct from tool completion. Never grant command credit to here-document bodies or unresolved commands. Handle continuations in supported words, separators and redirections, retaining commands after the closing delimiter and raw private evidence for review.
- WHEN interpreting results, THEN keep gateway controls and targeted follow-up probes outside the instruction pairs. Document reruns, regressions, failure trace review and retention or withdrawal advice, withholding attribution without evidence.

---


#### REQ-TESTS-177: Standard change path ceiling
The startup-loading baseline records the mandatory-context total of the standard change path — new-story, plan, tasks, implement, knowledge-update, review, verify, archive — and the fixed instruction text the CLI output carries in place of the skills; an anchor outside the fixture bounds the path total.
- WHEN the contract test runs, THEN the path total equals the sum of the eight stations' recorded mandatory context and does not exceed `STANDARD_PATH_CEILING_ANCHOR`
- WHEN the path total exceeds the anchor, THEN the failure names the path, the measured total and the anchor
- WHEN the cumulative and reference totals are measured, THEN each stays within its own anchor outside the fixture, and the `verify-quick` reference has its own recorded row
- WHEN the CLI's fixed escalation rule lines, granted-state rule line, abandon restoration line, abandon failure line and `change abandon --help` order text are measured, THEN each matches its recorded token row

---

## Edge Cases

- Executor unavailable, out of quota or rate-limited: the affected runs stay incomplete and the batch is preserved; a partial batch is never averaged into a verdict.
- A capture truncated by an output-byte cap, a deadline or a rate limit: treated as a diagnostic, never as comparison evidence, and labelled as such.
- A frozen baseline edited after the fact: refused — the policy's own content digest, its pair coverage and each recorded adjudication are re-derived before any verdict.
- Authorship of an artifact: not observable from a tool trace, because the CLI's own writes never appear in one; such dimensions are disclosed, not scored.

## Success Criteria

- **SC-1**: All eight scenarios validate offline against their private oracles, with the oracle never reaching the executor.
- **SC-2**: A paired comparison refuses any batch whose pairs, identity, manifests or recorded adjudications do not bind to the frozen baseline.
- **SC-3**: Every report states which dimensions are certified and which are only disclosed, so a completion number is never read as a claim about behaviour.

## Maintenance Rules

1. **Replace-in-Place**: MODIFIED User Stories and REQs directly replace existing versions
2. **Functional Grouping**: New requirements insert under the corresponding User Story
3. **No Inline Provenance**: Historical attribution only in Change History table
4. **Deprecation over Deletion**: Removed requirements move to Deprecated section

## Deprecated Requirements

_(None)_

## Change History

| Date | Change | Impact | Stories/REQs |
|------|--------|--------|-------------|
| 2026-12-23 | lower-skill-context-cost | ADDED REQ-TESTS-177 | REQ-TESTS-177 |
| 2026-12-13 | diagnose-read-only-handoffs | MODIFIED REQ-TESTS-114 | REQ-TESTS-114 |
| 2026-12-13 | bound-guidance-evidence | ADDED REQ-TESTS-166 | REQ-TESTS-166 |
| 2026-12-12 | guard-read-only-gateway | MODIFIED REQ-TESTS-115 | REQ-TESTS-115 |
| 2026-11-03 | retire-measurement | ADDED REQ-LIB-108; ADDED REQ-TESTS-146 | REQ-LIB-108, REQ-TESTS-146 |
| 2026-09-27 | isolate-detect-preserve-delegates | ADDED REQ-TESTS-126 | REQ-TESTS-126 |
| 2026-09-17 | enter-host-skill-stations | MODIFIED REQ-TESTS-115; MODIFIED REQ-TESTS-116 | REQ-TESTS-115, REQ-TESTS-116 |
| 2026-09-16 | generate-station-reference-map | MODIFIED REQ-TESTS-116 | REQ-TESTS-116 |
| 2026-09-07 | reduce-workflow-context | Created from archive | REQ-TESTS-114, REQ-TESTS-115, REQ-TESTS-116 |
