## US-1: Create Change Request [P0]

As a developer using Prospec,
I want to create a structured change request via `/prospec-new-story`,
so that I can clearly describe user stories, acceptance criteria, and functional requirements in INVEST format.

**Acceptance Scenarios:**
- WHEN running `prospec change story {name}` with explicit `--related-module <module>` options or `--no-related-modules`, THEN create `.prospec/changes/{name}/` containing `proposal.md` and `metadata.yaml` (status: story)
- WHEN ordinary Story creation finds an existing change directory THEN report the collision and preserve the directory
- WHEN describing requirements THEN guide writing multiple independent INVEST User Stories (with priority and WHEN/THEN acceptance scenarios)
- WHEN a new-contract standard/full proposal is authored, THEN complete its sourced premise before planning; re-entry updates the same proposal and preserves the acceptance amendment contract

- WHEN substantive proposal scenarios are complete THEN freeze them through the story CLI before advancing; creating the scaffold itself never freezes placeholders
- WHEN scenarios change later THEN use a reasoned amendment with the expected digest and preserve the capture status of each revision

### Behavior Specifications

#### REQ-CHNG-001: Create Change Directory
Use the `.prospec/changes/{name}/` directory for Story creation and explicit draft promotion.
- WHEN ordinary creation succeeds, THEN create directory with `proposal.md` and `metadata.yaml`
- WHEN an ordinary creation target already exists, THEN prompt and exit
- WHEN change story <name> --from-backfill-draft is invoked, THEN use REQ-SERVICES-139 in the existing draft directory only.

#### REQ-CHNG-002: Generate proposal.md
Generate a proposal.md in INVEST User Story format.
- WHEN completes, THEN contains multiple INVEST User Stories + acceptance scenarios
- WHEN `--description` provided, THEN written to Notes section
- WHEN referencing proposal-format, THEN includes Why, User Stories, Edge Cases, FR, SC, Open Questions
- WHEN the caller supplies a pre-rendered proposal body, THEN it is written verbatim and the template is not rendered — one creation procedure, whichever body it writes
- WHEN the caller supplies a `scale`, THEN it is written into `metadata.yaml` at creation, so a change whose scale is known up front needs no second command to record it
- WHEN the caller asks for a dry run, THEN every resolution and validation still runs — the collision refusal and the metadata schema check included — and nothing is written; the result says `dryRun`, and its file list is what WOULD be written rather than a claim that it exists
- WHEN a new proposal is scaffolded, THEN it includes a pending Premise skeleton under REQ-TYPES-111; the skill completes it under REQ-TEMPLATES-245 before planning when applicable.
- WHEN a story is created, THEN the creator captures retry linkage and returns matching abandoned reasons under REQ-LIB-101, including when a supplied proposal body is written verbatim.

#### REQ-CHNG-003: Explicit related-module scope at story creation
Story creation persists the caller-declared related-module scope instead of inferring it from the change name. Read-only module search remains a separate candidate-discovery surface.
- WHEN creation receives no explicit module list, THEN it refuses before creating a change directory or artifact, including under dry run; no keyword fallback supplies scope
- WHEN the caller supplies a module list, THEN metadata stores that list under `related_modules`, including an explicit empty array for ordinary creation; supplied bare names retain their existing validation without requiring a new module to be registered at story time
- WHEN `--related-module <name>` is supplied repeatedly, THEN creation uses that explicit list; WHEN ordinary creation supplies `--no-related-modules`, THEN creation receives an explicit empty list; providing both forms refuses
- WHEN neither creation-scope form is supplied, THEN the CLI reports the missing declaration without writing; freeze and amendment modes keep their own inputs and reject creation-only options
- WHEN module descriptions are displayed, THEN an optional index lookup resolves the declared names exactly and does not add keyword matches to scope
- WHEN --from-backfill-draft is supplied, THEN require at least one --related-module and refuse --no-related-modules, freeze or amendment modes before writing.

#### REQ-CHNG-004: Change Metadata Lifecycle
Track status via metadata.yaml, with `ai-knowledge/_status-lifecycle.md` as the single source of truth: `story` → `plan` → `tasks` → `implemented` → `verified` → `archived`; `scale: quick` permits `story` → `tasks`, a legal skip of plan.
- WHEN each workflow skill completes, THEN advance status per the canonical lifecycle: new-story → `story`, plan → `plan`, tasks → `tasks`, implement → `implemented`
- WHEN metadata `scale: quick`, THEN `story → tasks` is the single legal skip (no plan.md/delta-spec.md produced; spec and knowledge impact are re-checked by the archive Entry Gate against the actual diff)
- WHEN verify reaches grade S/A, THEN status → `verified`; WHEN grade B/C/D, THEN status unchanged (re-run after fixing)
- WHEN archive runs, THEN accept only `verified` changes
- WHEN any workflow skill needs the state machine, THEN point at `_status-lifecycle.md` as the source of truth
- WHEN gating artifacts, THEN Feature Specs are updated ONLY by `/prospec-archive` (Phase 3.5 graduation); `/prospec-verify` gates on Knowledge↔code and does NOT gate on Feature Spec freshness — preventing a verify↔archive deadlock
- WHEN reaching the S/A commit boundary, THEN final module-README Knowledge and factual-count sync precede final valid review/tests/verify, and a content-equivalent feature commit retains that evidence; archive remains the backstop that FAILs when unsynced, while Feature Specs remain archive-Phase-3.5-only
- WHEN `prospec change auto-draft` creates a change, THEN its `scale` is assigned from the drift check that triggered it rather than confirmed by a user — the lifecycle document includes this assignment alongside Draft-First autonomous selection and interactive human selection
- WHEN story scaffolding creates metadata, THEN it declares premise_version: 1 under REQ-TYPES-111; legacy records remain readable without that field.
- WHEN change abandon completes under REQ-SERVICES-128, THEN status becomes terminal abandoned outside the successful graduation chain; generic status cannot set or revive it.
- WHEN lifecycle source, deployed Knowledge or bundled guidance describes quick scale, THEN it names Draft-First autonomous selection, interactive human selection and auto-draft assignment consistently.
- WHEN lifecycle guidance names the status set, THEN its seven values match CHANGE_STATUSES including abandoned; stations and plan/Tastemaker human stop points do not add metadata statuses.

#### REQ-CHNG-005: Prevent Duplicate Changes
The explicit draft mode is the only exception to exclusive creation of a new change directory.
- WHEN ordinary Story creation or auto-draft encounters an existing directory, or explicit promotion collides with existing work outside REQ-SERVICES-139, THEN refuse creation and preserve existing files. Collision guidance must preserve the draft rather than suggest deletion.

#### REQ-TEMPLATES-032: New-Story Skill INVEST Guidance
`prospec-new-story.hbs` guides producing INVEST User Stories.
- WHEN triggered, THEN interview flow guides multiple independent Stories with P0/P1/P2 + WHEN/THEN
- WHEN complete, THEN conform to proposal-format.hbs + execute Knowledge Quality Gate
- WHEN substantive acceptance scenarios have been authored, THEN invoke the story freeze command before the next station; a later scenario change uses the controlled amendment path with its reason and expected digest
- WHEN authoring or re-entering a proposal, THEN the skill follows the sourced-premise authoring and same-change handoff in REQ-TEMPLATES-245.
- WHEN creating a story, THEN the agent judges scope from the requirement, relevant specs and source and supplies an explicit module list or an explicit empty declaration to the CLI; keyword search provides candidates rather than a final scope
- WHEN the proposal becomes concrete or is re-entered, THEN the skill reconciles Related Modules with the declaration through the correction command; actual requirement reduction still follows existing human decision and amendment paths

#### REQ-TEMPLATES-150: metadata.yaml Format Reference
`references/metadata-format.hbs` is the single authority for the metadata.yaml serialization format (canonical field order, minimal quoting, `created_at` ISO 8601, `quality_log` entry shape); semantics remain owned by the CLI schema and `_status-lifecycle.md`; downstream guidance uses public commands/help and the deployed lifecycle document rather than requiring access to Prospec source files.
- WHEN new-story/ff scaffold metadata.yaml, THEN use the CLI serialization conventions. The reference loads on demand at new-story startup and at ff Phase 2.
- WHEN a downstream skill (plan/tasks/implement/review/verify/archive) appends a `quality_log` entry or edits `status`, THEN follow the reference's entry shape — `result` stays the gate three-state, the verify grade lives in `grade`, never in `result`
- WHEN the reference documents field domains, THEN it preserves CLI schema ownership and points readers to public commands/help or the deployed lifecycle document for operations, without requiring Prospec source files or restating the executable schema
- WHEN documenting acceptance metadata, THEN explain pending, frozen and late-capture states, revision identity, CLI freeze and amendment audit fields, story origin versus capture timing, and advisory recording under REQ-LIB-085 without teaching manual serialization.
- WHEN describing quality_log entries, THEN the reference does not impose a one-entry-per-station cardinality
- WHEN documenting abandonment and retry linkage, THEN the reference names the CLI-owned fields and their schema owner without teaching manual metadata mutation.
- WHEN documenting related-module scope, THEN the reader reference distinguishes legacy absent scope from explicit `[]`, identifies the public create/correction inputs and points to CLI help; it teaches no manual metadata serialization, correction-history field or scope-confirmation state
- WHEN metadata preservation is documented, THEN the reader guide distinguishes extensible metadata objects, closed retry linkage, raw readable test-policy metadata and closed recognized/new policy descriptors; it separates partial updates from explicitly replaced snapshots, names the modeled-object reserved-key refusal under REQ-TYPES-064, and describes additive defaults without claiming byte-identical YAML serialization.

---

#### REQ-TYPES-103: Acceptance baseline revision contract
Change metadata supports an optional versioned acceptance baseline with a current revision pointer and complete revisions, without requiring it on legacy reads. New story scaffolds declare the contract with no frozen revision.
- WHEN a revision is saved, THEN it contains scenario identities, original text, proposal locations, a canonical digest, its previous digest when present, capture time/status/origin, and a reason
- WHEN canonical scenario text differs only in LF versus CRLF, THEN its digest is identical; semantic whitespace and order remain significant, while source line numbers and timestamps do not affect the scenario digest
- WHEN metadata contains an invalid revision chain, digest, duplicate identity, or current pointer, THEN the baseline is refused rather than silently repaired
- WHEN any revision is created by freeze or amendment, THEN its origin is derived from that invocation's captured_status: story only for story status and late-capture for plan/tasks/implemented, never inherited from an earlier revision; inconsistent origin/status is refused on read, and legacy records without a baseline remain readable
- WHEN verify grades a baseline, THEN origin is provenance only; whether the current revision limits the grade follows its captured_status as REQ-LIB-085 states

---

#### REQ-LIB-084: Acceptance baseline parsing and mutation decisions
A pure acceptance-baseline engine extracts the documented proposal User Story / Acceptance Scenarios sections and decides freeze/amend readiness without performing I/O.
- WHEN parsing completed scenarios, THEN stable revision-scoped identities combine the story id and scenario ordinal, continuation lines are preserved, fenced examples are ignored, and empty, duplicate, known-placeholder or unsupported sections produce actionable refusal
- WHEN freezing the same canonical content again, THEN the decision is a no-op; replacing existing content requires amendment with a non-empty reason and the expected current digest
- WHEN amendment repeats identical content with a matching current digest, THEN it is a no-op without another revision or quality_log entry
- WHEN status is verified or archived, THEN freeze and amendment are refused with a new-change remedy; permitted mutations preserve the lifecycle status
- WHEN current proposal scenarios differ from the baseline, THEN the engine reports mismatch without replacing the baseline or asserting semantic noncompliance

---

#### REQ-SERVICES-114: Controlled scenario freeze and amendment
The story CLI exposes mutually exclusive --freeze-scenarios and --amend-scenarios modes for an existing named change, delegated to the acceptance mutation service. The creation mode continues to scaffold without freezing placeholder content.
- WHEN --freeze-scenarios runs on a valid completed proposal, THEN the baseline and its quality_log entry are written through the existing metadata owner in one atomic document update
- WHEN --amend-scenarios is requested, THEN --reason and --expected-digest are required, both previous and new revision identities are audited, and the proposal itself is not rewritten by the CLI
- WHEN mutation mode is combined with create-only options, its expected digest is stale, input observations change, or validation fails, THEN CLI/service refuse before writing and preserve existing artifacts byte-for-byte
- WHEN a new-contract story enters plan, or quick enters tasks, THEN a pending baseline refuses with the story-freeze remedy; legacy metadata remains admissible with an explicit limitation and no implicit capture
- WHEN freeze or amendment creates a revision, THEN its origin reflects the current capture status, including late-capture for implemented amendments of an originally story-captured baseline; no-op retries preserve provenance, and verified/archived capture or amendment is refused without lifecycle rollback
- WHEN new-story or ff finishes authoring a substantive proposal, THEN the workflow invokes the freeze mode before advancing; controlled amendments return through the story workflow and subsequent planning/verification consumes the revised baseline

---

## US-2: Generate Implementation Plan [P0]

As a developer using Prospec,
I want to auto-generate a structured implementation plan and change spec from proposal.md,
so that I clearly know which modules to change, what the steps are, and the REQ ID tracking for each requirement.

**Acceptance Scenarios:**
- WHEN running `/prospec-plan` THEN read proposal.md + Knowledge and produce plan.md and delta-spec.md
- WHEN delta-spec is generated THEN each requirement has an ID in `REQ-{MODULE}-{NUMBER}` format
- WHEN there are more than 10 steps THEN suggest splitting into multiple Stories

### Behavior Specifications

#### REQ-CHNG-006: Load Proposal and Module Context
- WHEN starts, THEN read proposal.md + related module READMEs
- WHEN Constitution exists, THEN inject as context
- WHEN matching feature specs exist, THEN load as Layer 0 context

#### REQ-CHNG-007: Identify Related AI Knowledge Modules
- WHEN proposal marks related modules, THEN read `modules/{module}/README.md`
- WHEN module README missing, THEN skip with warning

#### REQ-CHNG-008: Constitution Injection (site-specific)
- WHEN Constitution exists, THEN each planning skill checks only its **site-specific** rule (new-story→INVEST, plan→dependency-direction/layering, tasks→TDD coverage), NOT a generic ">= 3 principles" scan — the full every-principle audit is `/prospec-verify` V3/5 only (REQ-TEMPLATES-133)
- WHEN absent, THEN skip

#### REQ-CHNG-009: Generate plan.md
- WHEN context loaded, THEN includes Overview, Affected Modules, Steps, Risk Assessment
- WHEN steps > 10, THEN suggest splitting Stories
- WHEN MODIFIED requirements, THEN reference Before from feature spec

#### REQ-CHNG-010: Generate delta-spec.md
- WHEN plan generated, THEN delta-spec.md created with ADDED/MODIFIED/REMOVED
- WHEN added, THEN includes Description, Acceptance Criteria, Priority
- WHEN modified, THEN includes Before, After, Reason

#### REQ-TEMPLATES-059: Plan Call Chain, Architecture Verification, and Multi-Candidate Selection
Plan Call Chain, architecture verification, and multi-candidate selection in `/prospec-plan` and plan-format.
- WHEN prospec-plan produces plan.md, THEN include a Call Chain section (and plan-format.hbs defines it)
- WHEN metadata.scale is full, THEN Phase 4 uses Best-of-N generation, mechanical metrics and in-session rationale for the recommendation and applies REQ-TEMPLATES-236 to the choice.
- WHEN Plan Phase 6 runs, THEN an independent Architecture Verifier audits the plan and delta-spec against project architecture principles and the orthogonal rubric
- WHEN verify dimension 3/5 runs, THEN re-check layering against the Constitution

#### REQ-TEMPLATES-125: Plan Conditional User Story Flow Diagram
`/prospec-plan` produces a Mermaid behavior/decision flow diagram in plan.md (Section 5) for structurally complex user stories, following the `_diagram-conventions.md` conventions, complementary in scope to the Call Chain (REQ-TEMPLATES-059).
- WHEN a user story matches any-of the structural signals (>=2 branching decision points / >=3 sequential state transitions or multiple terminal states / cross-module, cross-role where sequence is the key to understanding), THEN plan.md embeds one Mermaid diagram of that story's behavior/decision flow
- WHEN a user story is a single linear happy path or a single-step CRUD, THEN do not produce a flow diagram
- WHEN producing a flow diagram, THEN follow the `_diagram-conventions.md` classDef/node conventions, and the diagram block does not count toward the 120-line standard cap
- WHEN describing the diagram-production step, THEN prospec-plan Phase 4 reads `_diagram-conventions.md` on-demand, and never adds it to Startup Loading (cache stability)

#### REQ-TEMPLATES-182: Plan Architecture Verifier Rubric Reference
A structured architecture verification rubric template (`plan-verifier-rubric.md`) defining architecture-agnostic orthogonal criteria decomposition for plan-stage review.
- WHEN `plan-verifier-rubric.md` is rendered, THEN it defines five orthogonal evaluation dimensions: Project Layering & Dependency Direction, Blast Radius & Ripple Effects, State Safety & Reversibility, Delta-Spec Completeness, and Reuse & Single-Source
- WHEN the Reuse & Single-Source dimension is applied, THEN for every new writer / creator / parser / formatter surface the plan introduces, the verifier either names the target project's existing owner with retrieval evidence (module README Modification Guide, conventions, module map, grep) or confirms the plan argues the rewrite explicitly; a plan with no new surface states a vacuous PASS, an owner search that finds nothing records that negative evidence, evidence collection may be delegated to a fast executor while the verifier only adjudicates, and a `standard` plan missing its `Simpler Alternative` counts as an unargued rewrite
- WHEN an existing owner is bypassed without a stated rationale, or a `standard` plan lacks its Simpler Alternative, THEN the Verdict table grades it FLAWS regardless of the path the surface sits on (Break-Glass Override unchanged); the rubric names the single-source bypass criterion in `review-format.md` only as the review-stage counterpart — whose two-condition threshold is deliberately narrower — and never restates its definition
- WHEN evaluating a project, THEN the rubric instructs dynamic inspection against the project's `CONSTITUTION.md` and `_conventions.md` without hardcoding CLI-specific layers
- WHEN measured for knowledge token budget, THEN the template size remains within the `reference_per_file` budget
- WHEN the Architecture Verifier writes a full report, THEN the reference owns a JSON schema with `verdict`, the exact five dimensions, evidence, and warnings; for the receipt it points at its station's own `delegation-protocol.md` — a readable non-empty schema-valid file, a bounded wait, disclosed terminal degradation — instead of restating it, and NEVER synthesizes PASS
- WHEN the payload schema section renders its `verdict` and `dimensions` rows, THEN their vocabulary is projected from `PLANNING_VERDICTS` and `PLAN_VERIFIER_DIMENSIONS` through the render context, the section states that `rationale` and each `warnings[]` item are single-line and bounded by the injected relayed `summary` ceiling (detail belongs in `evidence`), and the receipt is recorded with `prospec change log --skill prospec-plan --verifier-report <file>`
- WHEN the architecture rubric describes its audit, THEN it defines checks without claiming to eliminate confirmation bias
- WHEN proposal Success Criteria or delta-spec requirements contain quantitative acceptance targets, THEN dimension 4 requires a measured baseline for each target with HEAD/version, value, the target project's measurement command, target and gap; an unmet gap requires a closing mechanism and estimated improvement distinct from measured evidence
- WHEN a quantitative acceptance target lacks a measured baseline, or an unmet gap lacks a corresponding closing mechanism, THEN the Verdict table grades it FLAWS; met-target, non-target and unavailable-measurement treatment follows REQ-TEMPLATES-243, without extending the five-dimension report schema
- WHEN the rubric describes confirmation, THEN it specifies the plan confirmation shape in REQ-TYPES-096, uses the same receipt protocol and records the file through the same verifier-report sink.

#### REQ-TEMPLATES-243: Quantitative target baseline authoring
The plan-format reference guides authors to record a measured baseline for quantitative acceptance targets in proposal Success Criteria or delta-spec requirements, using the target project's own measurement method.
- WHEN a quantitative acceptance target is present, THEN its plan records the measured HEAD/version, baseline value, measurement command, target and gap; an unmet gap includes the closing mechanism and estimated improvement distinguished from measured evidence
- WHEN recording this evidence, THEN the reference explains the fields and provides a placeholder example near Risk Assessment while preserving existing numbered sections and their order
- WHEN the baseline already meets the target, THEN it still records the value and gap and does not invent a closing mechanism; when no quantitative acceptance target exists, no baseline is required
- WHEN a number is an identifier, version or non-acceptance example, THEN it does not alone trigger the quantitative target check; unavailable measurement is disclosed rather than invented or represented as unmeasured zero
- WHEN the new baseline guidance or example is rendered, THEN measurement commands, paths and thresholds remain target-project placeholders rather than this repository's constants, and no host/model is prescribed; existing workflow commands and format numbers retain their own contracts
- WHEN plan or fast-forward runs at standard/full scale, THEN its deployed shared references provide this guidance; quick retains its existing plan skip


#### REQ-TEMPLATES-183: Shift-Left Architecture Verifier in prospec-plan
Phase 6 of `/prospec-plan` performs independent architecture verification against plan.md and delta-spec.md using orthogonal criteria decomposition.
- WHEN Phase 6 begins, THEN `prospec-plan` loads `references/plan-verifier-rubric.md` on-demand in-phase without placing it in Startup Loading
- WHEN the environment supports subagents (`can_spawn_subagent: yes`), THEN an independent fresh-context Architecture Verifier subagent is spawned to audit `plan.md` and `delta-spec.md`
- WHEN the environment does not support subagents, THEN verification degrades to a two-phase prompt isolation with clear notification to the developer
- WHEN preparing the plan for audit, THEN its Risk Assessment incorporates the plan report warnings in this change’s quality_log by reference. The report includes findings and advisory mitigations in its logged fields so recording advice alone leaves both audited files unchanged.
- WHEN false positives occur, THEN the developer may exercise Break-Glass Override by providing a manual bypass rationale
- WHEN `/prospec-ff` executes Plan phase verification, THEN it aligns with the same architecture verification gate and degradation policy
- WHEN the verifier returns a report path or completion prose, THEN Phase 6 MUST apply the Physical Receipt Verification Protocol of its own `references/delegation-protocol.md` — a readable non-empty file valid against the rubric-owned report schema, a bounded wait — before progression, and NEVER fabricate a report or fresh-context PASS; terminal failure follows the disclosed degraded path
- WHEN plan or ff runs Phase 6, THEN complete REQ-TEMPLATES-265 before handoff. Before edits retain exact plan and delta-spec texts associated with the accepted attempt. After receipt and immediately before submission compare inputs with the audit snapshot and discard stale reports. On re-entry check the prior snapshot, pending items and external inputs. An interim verdict cannot authorize handoff.
- WHEN confirmation runs, THEN plan and delegation guidance require a fresh strongest-available delegate when supported, the same checks with two-phase prompt isolation on the single-context path, explicit disclosure of the actual path in either case, and the existing ticketless physical receipt, bounded retry, failure logging and degradation rules.
- WHEN briefing the confirmation checker, THEN supply the preceding accepted attempt, its mandatory items, the two-file diff since that version, applicable Spec clauses and current file hashes. Assign the project’s artifact language to summary and evidence, preserve identifiers and require a file-path-only return. Keep shipped guidance and CLI messages host-neutral.

#### REQ-TESTS-089: Contract Tests for Plan Verifier and Rubric
Contract test suite asserts the invariants of the Plan Architecture Verifier and its rubric.
- WHEN contract tests execute, THEN they assert `plan-verifier-rubric.md` is cited on-demand in Phase 6 and excluded from Startup Loading
- WHEN measuring reference size, THEN `plan-verifier-rubric.md` satisfies the `reference_per_file` budget
- WHEN verifying reference deployment, THEN `getSkillReferences` contains `plan-verifier-rubric.md` for both `prospec-plan` and `prospec-ff`
- WHEN baseline contracts execute, THEN section-scoped assertions cover dimension 4, the FLAWS condition, the authoring fields and placeholder example, and met-target/non-target/unavailable-measurement boundaries
- WHEN new baseline guidance is mutated by removing a required clause/field, weakening a FLAWS condition or inserting project/host-specific measurement constants, THEN its corresponding contract fails; the contracts preserve numbered-section order, the five-dimension schema, shared plan/ff deployment and existing scale behavior

---

## US-3: Smart Context Loading [P1]

As a developer using Prospec,
I want the Plan phase to auto-detect Brownfield/Greenfield and adjust the context strategy,
so that existing projects leverage Knowledge to produce precise plans, and brand-new projects are guided through compensatory context collection.

**Acceptance Scenarios:**
- WHEN `ai-knowledge/modules/` has >= 2 modules with README.md THEN Brownfield Mode + auto-synthesize Technical Summary
- WHEN < 2 modules THEN Greenfield Mode + guide compensatory context collection

### Behavior Specifications

#### REQ-TEMPLATES-033: Plan Skill Feature Spec Loading
The plan skill loads its Layer 0 context at Startup: the Product Spec in full, and Feature Specs through `prospec spec show <feature> --story <ids>` for the features `feature-map.yaml` maps to the change's related modules (story ids taken from the feature hub file's story list), never the whole `specs/features/` directory; it then detects the Context Mode.
- WHEN Startup Loading, THEN read Feature Specs + Product Spec as Layer 0 context + detect Context Mode
- WHEN Brownfield, THEN synthesize Technical Summary (module overview + patterns + constraints)
- WHEN Greenfield, THEN guide compensatory collection + suggest Knowledge generation
- WHEN delta-spec generated, THEN each REQ includes Feature/Story routing fields
- WHEN Phase ends, THEN execute Knowledge Quality Gate
- WHEN delta-spec generated, THEN each MODIFIED/REMOVED REQ's `**Feature**` header is checked mechanically by `prospec check` to resolve to the feature that hosts the REQ id, while the ADDED `**Story**` follows the delta-spec-format reference's trust-zone numbering as an authoring rule rather than a mechanical check
- WHEN the Feature Specs are read at Startup, THEN they are read story-by-story through `prospec spec show <feature> --story <ids>`, and the whole `specs/features/` directory is never read

#### REQ-SPEC-012: Delta-Spec Feature Routing Metadata
Each REQ in delta-spec.md adds Feature/Story routing fields, specifying which Feature Spec to write to at archive time. The `**Story**` value is a trust-zone story number, not a proposal.md number: archive routes an ADDED REQ to the slice owning that story, while a MODIFIED or REMOVED REQ is located by its REQ id and the field stays a human-read, auditable pointer to where the REQ already lives.
- WHEN ADDED/MODIFIED REQ, THEN includes `**Feature**: {feature-name}` field
- WHEN ADDED/MODIFIED REQ, THEN includes `**Story**: US-{N}` field
- WHEN Plan Skill generates delta-spec, THEN routing fields auto-populated
- WHEN an ADDED REQ lands under an existing trust-zone story, THEN its `**Story**` is that story's number in the target Feature Spec; opening a new story uses the feature's current highest story number plus one
- WHEN a MODIFIED or REMOVED REQ carries `**Story**`, THEN it names the trust-zone story the REQ currently lives under, and archive resolves the REQ by its id regardless

#### REQ-TEMPLATES-206: Plan Brownfield/Greenfield Detection
- WHEN >= 2 modules with README.md, THEN Brownfield Mode
- WHEN < 2, THEN Greenfield Mode + suggest `prospec knowledge init`

#### REQ-TEMPLATES-042: Plan Technical Summary (Brownfield)
- WHEN Brownfield, THEN plan.md includes module overview table + existing patterns + architecture constraints

#### REQ-TEMPLATES-043: Plan Technical Context (Greenfield)
- WHEN Greenfield, THEN plan.md includes tech stack detection + structure scan + [TBD] markers

#### REQ-TEMPLATES-044: plan-format.hbs Technical Summary Section
- WHEN referenced, THEN includes Brownfield/Greenfield mutually exclusive formats
- WHEN produced, THEN only one format appears
- WHEN referenced, THEN also includes an optional, additive "External Library Usage" subsection (on-demand, untrusted) that does not alter the mutually-exclusive Brownfield/Greenfield formats

---

## US-4: Decompose Task List [P0]

As a developer using Prospec,
I want to auto-decompose the implementation plan into an executable task list ordered by architecture layer,
so that I can implement step by step, track progress, and estimate effort.

**Acceptance Scenarios:**
- WHEN running `/prospec-tasks` THEN tasks.md is grouped in the dependency order defined by the project’s architecture
- WHEN a task is dependency-free THEN it may carry the optional `[P]` marker when that helps split the work
- WHEN writing a task THEN use checkbox format and tag non-code tasks with `[M]` or `[V]`; a `~{lines} lines` estimate is optional

### Behavior Specifications

#### REQ-CHNG-011: Decompose Plan into Tasks
`/prospec-tasks` decomposes into a tasks.md grouped by architecture layer. Its plan.md prerequisite is scale-conditional: the `prospec change tasks` CLI reads the light-scale artifact registry instead of assuming every change has a plan.
- WHEN plan.md valid, THEN tasks.md groups by architecture layer
- WHEN parallelizable, THEN `[P]` may be added; its presence does not gate completion
- WHEN the proposal declares a `## Design Source`, THEN tasks.md carries the UI tasks and the visual regression test task REQ-TEMPLATES-271 requires
- WHEN `scale: quick`, THEN the plan.md prerequisite is skipped and tasks are decomposed from proposal.md, advancing `story → tasks`
- WHEN `scale: backfill`, THEN the station refuses: backfill records existing code and its contract forbids tasks.md

#### REQ-CHNG-012: Architecture Layer Ordering
Order groups by the project’s architecture and dependency direction, with lower layers before their consumers; derive the layer names from project conventions rather than prescribing a fixed framework topology.

#### REQ-CHNG-013: Estimate Task Complexity
A task may include a `~{lines} lines` estimate when it helps the reader; when estimates are supplied, the Summary may include their total. Neither field gates the task contract.

#### REQ-CHNG-014: Checkbox Task Format
Tasks start with `- [ ]`, completed marked `- [x]`; a required kind marker `[M]` (manual) / `[V]` (verification) for non-code tasks; no marker means code, coexisting with `[P]` (`[P]` first). The definition is frozen in the tasks-format reference.

#### REQ-CHNG-015: Task Summary Statistics
tasks.md ends with a Summary section containing Total Tasks. Total Estimated Lines and Parallelizable Tasks are optional and included only when estimates or `[P]` markers were used.

#### REQ-CHNG-016: Plan Status Update
- WHEN plan complete, THEN metadata status → `plan`
- WHEN tasks complete, THEN metadata status → `tasks`

#### REQ-TEMPLATES-184: Candidate Evaluation Reference Template
A structured candidate evaluation rubric template (`candidate-evaluation.md`) defining orthogonal architecture generation, CLI-computed mechanical metrics, an in-session one-way rationale, and two selection paths.
- WHEN `candidate-evaluation.md` is rendered, THEN it defines orthogonal candidate generation guidelines (Option A Pragmatic/Minimal Surface vs Option B Decoupled/Clean Architecture)
- WHEN evaluating candidates, THEN it instructs dynamic anchoring to the project's manifests and `_conventions.md`
- WHEN comparing candidates, THEN blast radius and layering winners follow the `prospec validate candidates` metrics table, extensibility follows an in-session one-way rationale, and no Tournament Judge sub-agent or position-swapped scoring is required
- WHEN measured for knowledge token budget, THEN the template size remains within the `reference_per_file` budget
- WHEN a Candidate generator writes a delegated report, THEN this reference documents the JSON schema owned by `CandidatePayloadSchema` / `DecisionPayloadSchema`, a contract test pins the documented field set to the schema keys, for the receipt it points at its station's own `delegation-protocol.md` — a readable non-empty schema-valid file, a bounded wait, disclosed terminal degradation — instead of restating it, and the orchestrator NEVER substitutes a verbal or mock record
- WHEN selecting, THEN keep the original recommendation with `graded_by: in-session` in decision.json. Continue autonomously without a pause. Under a pause record the human choice with `change direction --select` in plan_directions without changing decision.json.
- WHEN documenting the decision schema, THEN distinguish the original recommendation in decision.json from the selected option in plan_directions and apply REQ-TEMPLATES-236 before verification.

---

#### REQ-TEMPLATES-185: Multi-Candidate Architecture Selection in prospec-plan
Phase 4 of `/prospec-plan` performs multi-candidate architecture selection with mechanical metrics for `scale: full` changes.
- WHEN `metadata.scale` is `full` (or requested on-demand), THEN Phase 4 loads `references/candidate-evaluation.md` in-phase on-demand without preloading into Startup Loading
- WHEN generating candidate architectures, THEN generate 2-3 orthogonal options, run `prospec validate candidates` for the metrics table, and write an in-session one-way rationale
- WHEN running in a subagent-capable environment, THEN parallelize candidate generation; degrade to sequential prompt isolation in single-context environments
- WHEN finalizing plan.md, THEN record trade-off analysis, winning option rationale, and non-selected candidate summaries in Technical Summary and Risk Assessment
- WHEN any Candidate generator returns a path or completion prose, THEN Phase 4 MUST apply the Physical Receipt Verification Protocol of its own `references/delegation-protocol.md` against the types-owned schema the reference documents before selection, and NEVER fabricate an option or decision; terminal failure uses the disclosed sequential degraded path
- WHEN candidates are ready, THEN follow REQ-TEMPLATES-236 in Phase 4. Use status again after Phase 6 completion under REQ-TEMPLATES-265 before handoff.

---

#### REQ-TESTS-090: Contract Tests Pin prospec knowledge verify Guidance
Contract tests assert that both `prospec-knowledge-update` and `prospec-implement` contain explicit instructions to run `prospec knowledge verify`.
- `tests/contract/skill-format.test.ts` asserts `skills/prospec-knowledge-update.hbs` instructs running `prospec knowledge verify <modules...>` after README content review/update.
- `tests/contract/skill-format.test.ts` asserts `skills/prospec-implement.hbs` instructs running `prospec knowledge verify <modules...>` before its final `prospec check --record-tests`.
- WHEN implement, knowledge-update, review or verify guidance prepares freshness stamps or evidence records, THEN section-scoped structural contracts require git add for newly created intended files before those operations, and four applied-deletion mutations each turn the corresponding contract red
- WHEN template changes are delivered, THEN regenerate the bundled templates and deployed skills through their existing owners and retain the quantitative skill/reference budgets

---

#### REQ-TEMPLATES-186: Task Architecture & Contract Verifier Rubric Reference
A structured task verification rubric template (`tasks-verifier-rubric.md`) defining architecture-agnostic orthogonal criteria decomposition for tasks-stage contract review.
- WHEN `tasks-verifier-rubric.md` is rendered, THEN it defines four orthogonal evaluation dimensions: Bidirectional Contract Coverage, DAG Dependency & Layering Topological Order, TDD Module Test Closure, and Task Sizing & Marker Schema Compliance
- WHEN evaluating a project, THEN the rubric instructs dynamic inspection against the project's `CONSTITUTION.md`, `_conventions.md`, and `module-map.yaml` without hardcoding CLI-specific layers
- WHEN measured for knowledge token budget, THEN the template size remains within the `reference_per_file` budget
- WHEN the Task Verifier writes a report, THEN the reference specifies the four-dimension full report and the scoped tasks confirmation under REQ-TYPES-096. For either receipt it points to its station’s delegation-protocol.md for a readable non-empty schema-valid file, bounded wait and disclosed terminal degradation. Never synthesize PASS.
- WHEN the task rubric describes its audit, THEN it defines checks without promising prevention of requirement gaps or treating a missing optional parallel marker as a warning
- WHEN the tasks audit identifies a non-structural factual error requiring correction, THEN list it explicitly as mandatory and apply REQ-TEMPLATES-265 to tasks.md. Keep structural defects on the FLAWS path and allow advisory-only WARN to proceed subject to other gates.

---

#### REQ-TEMPLATES-187: Shift-Left Task Contract & DAG Dependency Verifier in prospec-tasks and prospec-ff
Phase 6 of `/prospec-tasks` verifies task contracts and DAG dependencies in full audits and applies REQ-TEMPLATES-265 for confirmation.
- WHEN Phase 6 begins, THEN `prospec-tasks` loads `references/tasks-verifier-rubric.md` on-demand in-phase without placing it in Startup Loading
- WHEN the environment supports subagents, THEN use a fresh independent Task Verifier. For a full audit check tasks.md against proposal.md at quick scale, or delta-spec.md and plan.md at standard and full scales.
- WHEN the environment does not support subagents, THEN verification degrades to a two-phase prompt isolation with clear notification to the developer
- WHEN the verifier report passes receipt verification, THEN the station records it through change log --skill prospec-tasks --verifier-report; CLI validates the payload, maps FLAWS to FAIL and status supplies the next route or escalation decision; human overrides follow the CLI event-bound single-use policy of REQ-SERVICES-126
- WHEN `/prospec-ff` executes Tasks phase verification, THEN it aligns with the same task verification gate and degradation policy
- WHEN the verifier returns a report path or completion prose, THEN the station MUST apply the Physical Receipt Verification Protocol of its own `references/delegation-protocol.md` — a readable non-empty file valid against the rubric-owned report schema, a bounded wait — before progression, and NEVER fabricate a report or PASS; terminal failure follows the disclosed degraded path
- WHEN the rubric's payload schema section renders its `verdict` and `dimensions` rows, THEN their vocabulary is projected from `PLANNING_VERDICTS` and `TASKS_VERIFIER_DIMENSIONS`, and the section states that `rationale` and each `warnings[]` item are single-line and bounded by the injected relayed `summary` ceiling
- WHEN tasks or ff verifies a task list, THEN complete REQ-TEMPLATES-265 before handoff. Retain the accepted tasks.md snapshot before edits, check inputs for staleness before submission and apply the same receipt and degradation policy to confirmations.

---

#### REQ-TEMPLATES-188: tasks-format.hbs Bidirectional Contract & Verifier Self-Check Enhancement
The `tasks-format.md` reference specifies bidirectional traceability self-checking guidelines and verifier compliance for tasks generation.
- WHEN referencing `tasks-format.md`, THEN it includes guidelines for forward REQ-ID coverage and backward traceability to plan steps when those artifacts exist, or proposal acceptance-scenario traceability under quick scale
- WHEN explaining layer ordering, THEN it specifies dynamic adaptation to project conventions with neutral examples only (e.g. `Domain → Ports → Adapters` or `Models → Services → Controllers`), never the host project's own dependency direction
- WHEN quick tasks are scaffolded or traced, THEN guidance uses proposal acceptance scenarios instead of requiring plan.md and delta-spec.md

---

#### REQ-TESTS-091: Contract Tests for Task Verifier and Rubric
Contract test suite asserts the invariants of the Task Verifier and its rubric.
- WHEN contract tests execute, THEN they assert `tasks-verifier-rubric.md` is cited on-demand in Phase 6 of `prospec-tasks` and Phase 4 of `prospec-ff`, and excluded from Startup Loading
- WHEN measuring reference size, THEN `tasks-verifier-rubric.md` satisfies the `reference_per_file` budget
- WHEN verifying reference deployment, THEN `getSkillReferences` contains `tasks-verifier-rubric.md` for both `prospec-tasks` and `prospec-ff`

---

#### REQ-TEMPLATES-189: Draft-First Protocol in prospec-new-story Skill
The `prospec-new-story` skill template operates under a Draft-First protocol by default to minimize cognitive interruption and context switching.
- WHEN activated without `--interactive`, THEN the skill autonomously infers a kebab-case change name and `metadata.scale` (with explicit reasoning) based on user prompt and `index.md` module keywords
- WHEN scaffolding and generating `proposal.md`, THEN the skill appends all inferred assumptions to a `## Stated Assumptions` section in the project's configured `artifact_language`
- WHEN intent ambiguity is high (key context/constraints missing and cannot be derived from code/specs), THEN the skill asks at most one targeted question at a time (Action: Question)
- WHEN `--interactive` is specified or requested, THEN the skill falls back to step-by-step interview and confirmation mode
- WHEN advisory checks (INVEST advisory check, knowledge single-line check) produce warnings, THEN they are silently recorded to `metadata.yaml` `quality_log` without blocking the workflow or cluttering the conversation
- WHEN Draft-First gathers Background and Value, THEN confirmed Why claims follow REQ-TEMPLATES-245; inferred scope or implementation assumptions do not substitute for source evidence.

---

#### REQ-TEMPLATES-190: Stated Assumptions Section in Proposal Format Reference
The proposal format reference (`references/proposal-format.md`) includes a structured `## Stated Assumptions` section.
- WHEN rendering `references/proposal-format.md`, THEN it defines the `## Stated Assumptions` section for capturing autonomous inferences (change name, scale, default constraints, boundary assumptions) for human review
- WHEN written in downstream projects, THEN the section is authored in the downstream project's configured `artifact_language`
- WHEN the proposal records problem evidence and verification, THEN Premise owns those fields under REQ-TEMPLATES-245; Stated Assumptions continues to disclose unconfirmed autonomous decisions.

---

#### REQ-TEMPLATES-191: Streamlined Next-Step Handoff Partial
The `_next-step-handoff.hbs` partial provides non-blocking, direct next-step guidance across all SDD skill templates.
- WHEN a skill completes and renders the Next-Step Handoff section, THEN it recommends the successor skill and command directly without asking blocking `Run <next-step> now? (Y/n)` questions
- WHEN the lifecycle reaches a terminal or non-advancing state, THEN it directs the user to the appropriate review, corrective, or periodic skill (e.g. `/prospec-learn`)

---

#### REQ-TESTS-092: Contract Tests for Draft-First Protocol and Streamlined Handoff
Contract tests verify that generated skill templates conform to the Draft-First protocol and streamlined handoff rules.
- WHEN verifying `prospec-new-story`, THEN contract tests assert Draft-First instructions, Stated Assumptions requirements, `--interactive` fallback, and silence-aware quality logging
- WHEN verifying `_next-step-handoff.hbs` and rendered skills, THEN contract tests assert the absence of blocking `(Y/n)` prompts
- WHEN verifying `references/proposal-format.md`, THEN contract tests assert the presence of `## Stated Assumptions`

---

#### REQ-TYPES-086: Cascade and Circuit Breaker Types
The types module exports type definitions and Zod schemas for pipeline cascading orchestration, oscillation detection, and circuit breaker states.
- WHEN cascade types are imported, THEN `CascadeScale`, `CircuitBreakerState`, `OscillationRecord`, and `EscalationReport` are available
- WHEN validating cascading configuration or state, THEN Zod schemas enforce type constraints; `maxReviewRounds` accepts the inclusive range 1–5 and defaults to 3
- WHEN CircuitBreakerConfigSchema parses configuration without maxConsecutiveTestFailures, THEN default it to three independently of maxReviewRounds and maxOscillationFlips; explicit values must be positive integers.
- WHEN a test gate refusal carries escalation, THEN its typed error includes the actual reason and CircuitBreakerState without changing the successful ReviewMergeResult contract into a fake success.
- WHEN a station-to-station recovery loop reaches its retry limit, THEN `EscalationReportSchema.type` accepts `station_retry_limit_exceeded` alongside the existing kinds (append-only, matched by value)

---

#### REQ-LIB-057: Oscillation Breaker and Circuit Breaker Logic
The lib module provides a `ReviewCircuitBreaker` utility to guard against runaway loops and flip-flop defect oscillations.
- WHEN a defect or test flips from FAIL to PASS to FAIL, THEN `detectOscillation` returns true and identifies the oscillating signature
- WHEN the in-loop round count reaches the configured maximum (default 3, max 5) while unresolved criticals remain, THEN `checkCircuitBreaker` trips and returns an `EscalationReport`
- WHEN evaluating oscillation and fix-induced triggers, THEN `checkCircuitBreaker` applies the complete findings snapshot convergence policy in REQ-LIB-063.
- WHEN observed consecutive test failures reach maxConsecutiveTestFailures, THEN checkCircuitBreaker reports persistent_test_failure with count, threshold and human-escalation diagnostics even when no finding is critical and no review round advanced.
- WHEN the test gate is blocked and the failure threshold remains reached, THEN continue reporting persistent_test_failure; a fresh certified successful observation resets the test-failure input without resetting unrelated breaker state.

---

#### REQ-LIB-058: Dynamic Multi-Language Project Test Command Detection
The lib module dynamically detects and resolves test commands across multiple programming ecosystems (`src/lib/project-runner.ts`).
- WHEN `tech_stack.test_command` is set in `.prospec.yaml`, THEN that command is returned verbatim
- WHEN `tech_stack.test_command` is unset, THEN `detectTestCommand` checks project manifests (`Cargo.toml` -> `cargo test`, `pytest.ini`/`pyproject.toml` -> `pytest`, `go.mod` -> `go test ./...`, `package.json` -> package manager test script) and returns the matching test command or null

---

#### REQ-SERVICES-091: Cascade Orchestration Service and Transition Evaluator
The services module provides Tastemaker delivery generation for autonomous cascading (`generateTastemakerSummary`, `formatTastemakerPresentation`); station transitions are NOT evaluated here — `prospec status` (`lib/status-router`) is the single transition authority the cascade consults at every Step 5 [NEXT].
- WHEN a change achieves Verify Grade S/A, THEN verify recording advances metadata status to `verified` when it has not already reached that status, and the Tastemaker presentation names `human_signoff` as the next human decision without performing automated git commit or push
- WHEN `src/` is searched, THEN no `evaluateCascadeTransition` and no `CASCADE_STATIONS` exist; circuit-breaker types remain in `types/cascade.ts` for the review loop

---

#### REQ-TEMPLATES-192: Cascade Protocol, Circuit Breaker, and Project Test Runner References
The template library includes skill references for cascading execution, circuit breakers, and project test runner adapters.
- WHEN skills consult cascading references on demand, THEN `cascade-protocol.md`, `circuit-breaker.md`, and `project-test-runner.md` provide clear, verifiable rules for autonomous execution, runaway prevention, and ecosystem adaptation
- WHEN `cascade-protocol.md` states the plan → tasks gate, THEN it requires a recorded five-dimension Architecture Verifier PASS or WARN and completion of REQ-TEMPLATES-265, including successful recorded confirmation where required. A Break-Glass grant alone permits one new attempt under REQ-SERVICES-126 and does not satisfy the verifier gate.
- WHEN `cascade-protocol.md` renders its Station Transition Gates table, THEN every station named is a member of `SDD_STATIONS`, `promote` has a row, `awaiting_signoff` does not appear, and the verify row states that a B/C/D grade is routed back to verify by `prospec status`
- WHEN `cascade-protocol.md` lists scale-driven paths, THEN a `Scale: Backfill` trajectory `promote → knowledge-update → review → verify → Tastemaker sign-off` is present alongside quick/standard/full
- WHEN cascading and breaker references describe their mechanisms, THEN they state station instructions and stopping conditions without promising model reliability or a monetary cost bound
- WHEN cascade or breaker references present escalation exits, THEN they echo the CLI decision under REQ-TEMPLATES-244 and do not prescribe another round or self-authorized bypass
- WHEN the review transition row renders, THEN require successful review under REQ-TEMPLATES-066, passing tests and a recorded baseline before verify.

---

#### REQ-TEMPLATES-193: Autonomous Pipeline Cascading Integration in Prospec Skills
Prospec skill templates instruct AI agents to perform autonomous pipeline cascading gated on machine verifiers and human sign-off.
- WHEN cascading through plan, THEN apply the direction hold before verification under REQ-TEMPLATES-236 and continue automatically after plan completion subject to station gates.
- WHEN Grade S/A is reached in verification, THEN the agent presents the Tastemaker summary and halts for human sign-off before any commit or archive
- WHEN cascading enters a delegated station or receives its subagent result, THEN it MUST reload and follow that station's receipt/schema contract, MUST stop on a missing or invalid payload, and MUST NEVER use a verbal/mock shortcut or claim a fresh-context PASS without a verified physical report
- WHEN `prospec-ff` Phase 2 runs the INVEST check, THEN it is advisory — concerns are recorded via `prospec change log --result WARN` and never pause the Story — consistent with `prospec-new-story` and `cascade-protocol`
- WHEN `prospec-ff` Phase 3 or 4 runs, THEN it enters the `prospec-plan` / `prospec-tasks` station skill, records the verifier report via `prospec change log --skill <station> --verifier-report <file>`, and follows `prospec status`; the rendered skill carries no singular `FLAW` verdict
- WHEN prospec-ff cascades through review, THEN its execution instructions, phase gate and NEVER rules defer to REQ-TEMPLATES-066 and bar advancement on unresolved criticals or majors.

---

#### REQ-TESTS-093: Unit, Contract, and E2E Tests for Pipeline Cascading
The test suite validates pipeline cascading components, oscillation breakers, project test runner resolvers, and skill template contracts.
- WHEN running unit and contract tests, THEN oscillation detection, project test command resolution, and template contracts pass without regressions
- WHEN the cascade unit suite runs, THEN it covers `generateTastemakerSummary` / `formatTastemakerPresentation` only, and a contract test asserts the rendered `cascade-protocol` transition table against `SDD_STATIONS`

---

#### REQ-TEMPLATES-195: Per-station Execution Loop in cascade protocol
The cascading protocol defines a per-station execution loop whose first step loads the station instructions using the rendered host capability policy on every transition and re-entry.
- WHEN a station is entered during cascading, THEN the loop runs Step 1 [LOAD] (invoke or reinvoke the station skill for persistent-reattach; otherwise run prospec status and read its SKILL.md, with native-load failure using the same fallback) → Step 2 [ENTRY] (station entry gates) → Step 3 [EXEC] (per SKILL.md and its on-demand references) → Step 4 [GATE] (machine verifiers; FAIL trips the Oscillation Breaker) → Step 5 [NEXT] (prospec status, then back to Step 1).
- WHEN the loop identifies the skill, THEN it uses the canonical skill identity and harness-neutral guidance; fallback paths derive from deployment metadata, never an absolute or hardcoded installation root.
- WHEN Step 5 reads ESCALATE_TO_HUMAN, THEN halt and present the CLI escalation decision with its actual trigger. For AWAITING_HUMAN_PLAN_SIGNOFF present the outstanding direction choice and resume at Step 1 after authorization. For KNOWLEDGE_INPUT_INVALID present the named input for repair. These last two halts emit no escalation report. All three leave the Next Station column unchanged.
- WHEN executing plan in Step 3, THEN honor the direction hold inside that station before dispatching verification. Re-enter through Step 1 after the answer and follow the current route without another routine approval.
- WHEN the route is AWAITING_HUMAN_VERIFIER_DECISION, THEN halt for the outstanding corrections under REQ-TEMPLATES-265 without emitting an escalation report or changing the Next Station column. On explicit reply re-enter through Step 1.

---

#### REQ-TEMPLATES-196: Standardized fresh-context delegation without named agents
Heavy stations delegate to fresh context through the shared harness-capabilities partial, never through named agents or tools.
- WHEN review or verify requires fresh context, THEN it resolves the sub-agent-vs-degradation path from the `can_spawn_subagent` capability flag via the harness-capabilities partial
- WHEN any skill or reference body describes delegation, THEN it names no harness-specific tool (`view_file`, `invoke_subagent`) and no plugin agent type (`code-reviewer`, `security-auditor`, `test-engineer`)

---

#### REQ-TYPES-087: ChangeRoute carries the next station's skill path
The ChangeRoute contract carries an optional canonical nextSkill identity alongside the existing optional nextSkillPath for the next station's skill file. These fields are display-only and do not decide routing.
- WHEN a next station and a configured agent both resolve, THEN nextSkill is STATION_SKILLS[next] and nextSkillPath is the resolved skill file path.
- WHEN the change is terminal, THEN nextSkill and nextSkillPath are absent.
- WHEN a next station resolves but no agent configuration is readable or configured, THEN nextSkill is still present and nextSkillPath remains absent.
- WHEN structured status is returned, THEN nextSkill is additive and all existing route fields and reference-map meanings are preserved.

---

#### REQ-LIB-059: Pure resolver for the next station's skill path
A pure resolver derives the next station's canonical skill identity from STATION_SKILLS, separately from the existing configured-agent skill file path resolver.
- WHEN given a non-null station, THEN resolveNextSkill returns STATION_SKILLS[station] without a host sigil; when the station is null it returns null, independently of configured agents.
- WHEN given a non-empty agent list and a non-null station, THEN resolveNextSkillPath returns {canonicalSkillPath}/{STATION_SKILLS[station]}/SKILL.md, where the canonical root comes from the first configured agent's registry entry, retaining its existing path semantics.
- WHEN the agent list is empty or the station is null, THEN the path resolver returns null.
- WHEN resolving identity or path, THEN no I/O is performed and no station decision is changed.

---

#### REQ-SERVICES-092: status service attaches the resolved skill path
The status service enriches each route with the next station's canonical skill identity and any resolvable deployment path, using the pure resolvers.
- WHEN the service routes a change whose route resolves a next station (`next !== null`), THEN it calls the identity resolver with the routed next station and sets nextSkill, and separately resolves nextSkillPath from the configured agents.
- WHEN config cannot be read or declares no agents, THEN nextSkill still identifies the routed station, nextSkillPath stays absent and routing is otherwise unchanged — except that an unreadable or unparseable `.prospec.yaml` resolves the opt-in pause as on, with a disclosed reason (REQ-SERVICES-116).
- WHEN the route has no next station (`next === null` — terminal `archived` or a `HUMAN_HALT_CODES` route), THEN no nextSkill, skill path or reference map is fabricated.
- WHEN enrichment runs, THEN the filesystem stays byte-identical and current, next, code, blocking gates and reasons are unchanged; the existing reference-map projection and filtering are retained.

---

#### REQ-CLI-039: status output surfaces the actionable skill target
prospec status presents the canonical next-station skill identity as the primary actionable target and a resolvable skill path as a separate fallback field. It does not infer the running host or promise any lifecycle capability.
- WHEN a routed change has nextSkill, THEN an action line below next names invoke skill prospec-<name> with guidance to follow the host loading policy; a nextSkillPath, if present, is printed separately as fallback: read <path> before station checks.
- WHEN a route resolves a next station but has no configured agent, THEN the skill action is still present without a fabricated fallback directory.
- WHEN the route has no next station (`next === null`), THEN no station action or fallback is printed; the terminal `archived` guidance is retained, an `ESCALATE_TO_HUMAN` escalation prints its own HALT guidance (REQ-CLI-023), an `AWAITING_HUMAN_PLAN_SIGNOFF` route prints its sign-off HALT guidance (REQ-CLI-056), and a `KNOWLEDGE_INPUT_INVALID` route prints a HALT telling the reader to repair the knowledge-sync input its reasons name and re-run `prospec status`; each halt code's lines come from one table keyed by `HumanHaltCode`, so a halt code without lines fails typecheck.
- WHEN formatting, THEN existing status, issue, next, reference-map, gate, reason and warning output is retained, repository-derived values including fallback paths are sanitized, and no routing or capability decision is made by the formatter.

---

#### REQ-TESTS-094: Contract, unit, and e2e coverage for station-transition awareness
The test suite pins capability-aware station-transition contracts with registry, unit, real-render integration, contract and CLI coverage.
- WHEN contract tests run, THEN each of the four hosts has section-scoped entry and cascade assertions for its lifecycle branch, re-entry and fallback; an applied mutation removing a required branch or leaking a forbidden host-specific name makes the corresponding assertion fail.
- WHEN group tests run, THEN all-persistent, all-tool-output, mixed, unknown and empty groups, member-order reversal and duplicate members exercise the conservative reducer; init's provisional entry and shared-output sync are covered independently.
- WHEN unit tests run, THEN identity and path resolvers, status enrichment with unreadable or empty configuration, terminal routes and all station targets retain their specified semantics; routing decisions are identical for unchanged workflow facts.
- WHEN e2e status runs, THEN identity-first action, optional separate fallback, additive JSON and existing phase/reference-map output are checked, with no-agent and terminal behavior covered by the appropriate lower-level fixtures.
- WHEN generated output is inspected, THEN no named plugin agent type or harness tool name occurs in skill/reference transition instructions, shared output is written once, repeated sync is stable, and user-managed content is preserved.

---

#### REQ-CLI-066: status output marks the next station as a context boundary
`prospec status` prints one fixed `context:` line for a routed change whose `next` is not null; the line says that the next step starts from the status output and the change's artifacts and that a new context is preferred when moving on from another station.
- WHEN a change's route has a non-null `next`, THEN the formatter prints the `context:` line after the action and fallback lines and before the reference-map lines
- WHEN the route has no next station (`next === null`), THEN no `context:` line is printed and the terminal and human-halt output of REQ-CLI-039 is unchanged
- WHEN `--json` is used, THEN the `StatusReport` carries no field for this line
- WHEN `prospec status --help` renders, THEN its Returns text describes the `context:` line

---

#### REQ-TEMPLATES-278: Cascade context rule at station boundaries
`cascade-protocol.md` states how a cascade relates to the context boundary at a station.
- WHEN the cascade protocol describes stepping manually, THEN it states that a cascade runs its stations in the orchestrating context, and that ending it at a station boundary lets each later station start in its own context, except that exploration, which writes no artifact, hands its findings to `prospec-new-story` in the same context
- WHEN the developer ends a cascade at a station boundary, THEN the protocol has that station close with its own Next-Step Handoff and names `prospec status` in a new context as the way to continue
- WHEN a cascade is running, THEN the protocol states that the new-context recommendation of a station handoff and of the `prospec status` `context:` line applies only after the cascade has ended, and that a halt the loop resumes from does not end it
- WHEN the rule is rendered for each configured host, THEN the text is the same and depends on no host capability

---

#### REQ-DOCS-004: CLI references describe the late-capture gap boundary
Both CLI references describe the timing and grading of acceptance amendments.
- WHEN reading either CLI reference, THEN find the tasks-onward boundary, story provenance, the qualification and cap in REQ-LIB-085 and the Knowledge and disclosure rules in REQ-SERVICES-136.
- WHEN the document contract runs, THEN it pins that statement in both languages with section-scoped assertions and is mutation-verified

---

