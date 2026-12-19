# AI Skills and the Workflow
[繁體中文](./workflow.zh-TW.md) • [Documentation](../README.md)

Prospec generates 16 Skills — 14 guide AI through the full SDD lifecycle, plus two periodic finishers: `prospec-quickstart` (onboarding) and `prospec-upgrade` (version upgrade):

| Skill | Canonical Skill | Description |
|-------|---------------|-------------|
| **Explore** | `prospec-explore` | Think partner for requirement clarification; researches existing approaches before a technical direction is chosen |
| **New Story** | `prospec-new-story` | Create structured change story |
| **Plan** | `prospec-plan` | Generate implementation plan + delta-spec |
| **Tasks** | `prospec-tasks` | Break down into executable tasks |
| **Fast-Forward** | `prospec-ff` | Generate story → plan → tasks in one go |
| **Implement** | `prospec-implement` | Implement tasks one-by-one; a UI change reads its declared Design Source with the host's tools |
| **Review** | `prospec-review` | Adversarial review → fix loop; spec-aware review until criticals and majors are resolved |
| **Verify** | `prospec-verify` | 5+1 dimension audit with quality grade (S/A/B/C/D); prompts commit at S/A |
| **Archive** | `prospec-archive` | Archive changes + Spec Sync + Knowledge sync Entry Gate |
| **Learn** | `prospec-learn` | Feedback promotion: recurring lessons → team `_playbook` / Constitution (auditable, human-gated) |
| **Knowledge Generate** | `prospec-knowledge-generate` | AI-driven module analysis and knowledge creation |
| **Knowledge Update** | `prospec-knowledge-update` | Incremental knowledge update from delta-spec |
| **Backfill Spec** | `prospec-backfill-spec` | Reverse-extract a Feature Spec draft from existing brownfield code (stages a draft, never writes the trust zone) |
| **Promote Backfill** | `prospec-promote-backfill` | Formalize a reviewed backfill draft into the backfill change scaffold (proposal + delta-spec + metadata, `scale: backfill`, `status: implemented`; a light scale — no plan/tasks). Archive writes the Feature Specs |
| **Quickstart** | `prospec-quickstart` | After `prospec quickstart` runs init + agent sync, localize skill triggers into your artifact language, prepare the Knowledge scan, and chain into `prospec-knowledge-generate` to seed AI Knowledge |
| **Upgrade** | `prospec-upgrade` | After `prospec upgrade` records the version, re-syncs agents, and back-fills missing init docs, work through the report's docs inventory: migrate drifted init-doc formats + enrich the docs it created, and localize triggers for newly-added skills (fill-missing only) — each with confirmation + a diff/content preview; never overwrites your authored content |

> [!NOTE]
> **Periodic Finisher Skills**: `prospec-quickstart` (runs once after `prospec quickstart`) and `prospec-upgrade` (runs during version upgrades after `prospec upgrade`) finish the judgment steps the CLI cannot handle deterministically. Both deploy to disk as Skills but are excluded from the always-loaded entry config; each deployed `SKILL.md`'s name and description still loads per session, so the saving is the entry-config listing, not the skill metadata.

## Quality Gates & Self-Improvement

Beyond the linear flow, every workflow Skill carries built-in quality machinery:

- **Output Contract** — each Skill self-reports `Met N/M | Overall: PASS|WARN|FAIL` against objective criteria, so you don't hand-check artifacts.
- **Capability-aware station entry** — Run `prospec status` at each transition and re-entry. Hosts with a `persistent-reattach` lifecycle invoke the named Skill and use its fallback file if invocation is unavailable. Hosts with a `tool-output` or `unknown` lifecycle read the specified `SKILL.md` directly. In both cases, load references at the phases that need them and check the entry gates.
- **Station reference maps** — `prospec status` shows the next station's references by phase, including conditional loading hints. A shared registry drives generated reference maps and deployment inventories; `prospec check`'s `skill-reference-map` check detects missing files and mismatched phase citations. Run `prospec agent sync` to refresh deployed Skills after correcting their source. See the [CLI reference](../reference/cli-reference.md).
- **Entry / Exit gates** — a Skill checks preconditions before running (Entry) and Constitution compliance after (Exit); WARN/FAIL records persist to a cross-stage `quality_log` so an earlier stage's concern surfaces at the next.
- **Skill instruction quality** — per-phase gate checklists (finer-grained than the skill-level Entry/Exit gates); outside the `prospec-ff` cascade, each linear-flow Skill (plan→tasks→implement→knowledge-update→review→verify→archive) ends with a status-aware **next-step handoff**; new-session detection of in-progress changes to resume; `prospec-implement` re-anchors `Progress X/Y | Goal | Next` after each task; and `prospec-explore` / `prospec-knowledge-generate` warn when the Constitution is still substantively empty (its gates would otherwise be no-ops); before a technical direction is chosen, `prospec-explore` and `prospec-plan` research existing approaches from the requirement itself — first-hand sources, each claim labelled a source fact, an inference or a measurement in this project, a stop condition, and a disclosed limitation when no search is available — and on plan-verifier FLAWS, `prospec-plan` triages each finding against the proposal and re-compares the alternatives once fixes to one mechanism keep introducing new problems. The stations also carry the loop's convergence discipline: define an input's legal range before patching around its boundary values, scope behavior one change would keep only for the next to remove into the same change as that removal, let an external tool produce its own judgment, keep claims about a tool's end result out of the Spec, and honor a stop condition already stated.
- **Executable Constitution** — rules carry RFC-2119 severity (MUST→FAIL / SHOULD→WARN / MAY→advisory); `prospec-verify` grades against them.
- **Deterministic drift gate** — `prospec check` machine-verifies spec ↔ code ↔ knowledge referential integrity with zero tokens; `prospec-verify` uses `prospec verify record` to recompute drift from current inputs. The generated CI workflow runs `prospec check --strict` on pull requests. With an optional `feature-map.yaml` (feature→module index, bootstrapped at archive) it adds two governance checks: REQ-prefix legality (WARN) and the feature→module edge (FAIL).
- **Adversarial review** — `prospec-review` runs between implement and verify. Normally an independent reviewer checks the cumulative diff in fresh context. Without subagents the same loop runs in one context. Resolve criticals and substantiated majors. Critical fixes require independent confirmation and a mutation-verified regression test. Apply only local drop-in fixes and escalate unsafe or ambiguous required work. If any critical or major needs a fix, fix every unresolved minor in the same batch, including those carried over from earlier rounds. Run tests after each fix and review again after each batch. Review the full diff by default. After the [required full rounds](../reference/configuration.md#workflow) in a loop, use `review merge --focus` only for bounded fixes in one module with unchanged contracts. Check every affected function, related defects and downstream effects, including unchanged callers. Apply the same required lenses and gates in both modes. Stop at the first passing round with no open criticals or majors and report remaining minors. The **commit boundary** is *after* verify reaches grade S/A, so implement + review + verify fixes land in one atomic commit (prospec prompts; it never auto-commits). Findings group instances of the same failure mode. Each applied fix sweeps that class and affected parallel sites, including test counts and owning requirements; the next reviewer receives the repaired classes and predicates to rerun. Repeated claim-wording loops converge by deleting the claim. Review skills installed in your environment that match the diff add their criteria each round, under prospec's own contract and the project's conventions. For accepted costs that grow with data volume, supply production data volume or an actionable measurement method. Either settles the request without changing the decision.
- **Feedback promotion** — every **Archive** auto-harvests a change's recurring lessons into a **version-controlled** ledger (`_lessons-ledger.md`); `prospec-learn` then scores them with an explicit reproducible rule (frequency + impact modules) and — only with explicit human approval — promotes them into the team `_playbook.md` or the Constitution; Archive also harvests each fixed finding that an installed review skill's criterion caught as a lesson. Before each collection it **sweeps both files for entries the project has outgrown** — a rule some gate now enforces, one whose subject is gone, or one that contradicts the Constitution — and surfaces each with its evidence for human retirement; expiry retires in place (a ledger row keeps every counter, a playbook id is never reused), so the audit trail survives the cleanup.

## Right-Sized Process (Scale)

Not every change deserves the full ceremony. At story time, `prospec-new-story` (or `prospec-ff`) assesses complexity against explicit criteria and records the scale in `metadata.yaml`: Draft-First selects it autonomously and records assumptions; interactive mode asks the human to decide; `prospec change auto-draft` assigns it from the triggering drift check.

| Scale | What changes |
|-------|--------------|
| `quick` | Slim proposal (single story, no FR/SC enumeration), **plan phase skipped entirely** (`story → tasks`), tasks and implementation still consult relevant module READMEs; review/verify report their delta-spec dimensions as `not-applicable` (never a fake PASS) |
| `standard` (default; absent on existing changes) | The current concise flow — plan ≤ 120 lines, closing with a required **Simpler Alternative** section (a materially simpler alternative or an explicit concession, plus a files/lines change-surface estimate) |
| `full` | Complete architecture analysis — expanded Technical Summary, per-entry-point Call Chains, Best-of-N candidate selection measured by `prospec validate candidates` (its recorded non-selected candidates stand in for Simpler Alternative) |

Two honest backstops keep `quick` from becoming a spec-drift hole: a change expected to touch spec-covered behavior is **vetoed out of quick** at assessment time, and the `prospec-archive` Entry Gate re-checks the **actual diff** — spec impact blocks archiving until a minimal Spec Impact section is added, and the knowledge-sync gate derives affected modules from diff paths instead of the absent delta-spec. Forward-change scales keep TDD, adversarial review, and Constitution audits; proven backfill has a separate fidelity contract where code review is optional.

Tasks also carry a **kind** marker (`[M]` manual, `[V]` verification, unmarked = code): completion rates count code tasks only, so an unchecked "run this command manually" reminder never blocks or distorts a gate.

<details>
<summary>Cache-Stable Prefix Ordering (advanced internals)</summary>

Every skill's Startup Loading section is ordered **static-first** so provider prompt caches
(Anthropic explicit `cache_control`, OpenAI/Gemini automatic prefix caching) can reuse the
longest possible prefix across triggers. Each loading item carries one of two markers:

- **`[STABLE]`** — changes only on `agent sync` or governance edits: startup-needed
  `references/` format specs, the Constitution, `_conventions.md`. These load first.
  (Phase-specific format specs in `ff` / `plan` / `archive` are instead read **per-phase
  on-demand** — off the stable prefix, so an early abort never pays for a later phase's format.)
- **`[DYNAMIC]`** — changes per knowledge update, per change, or per trigger: `prospec/index.md`
  (first after the cache boundary), module READMEs, `_playbook.md`, Feature/Product Specs,
  and `.prospec/changes/` artifacts. These load last.

The classification criterion is **cross-request prefix stability**, not "is it generated":
the entry config's Available Skills list is per-project fixed (it changes only when the
skill set changes), so it is `[STABLE]`. Extension authors adding skills must follow the
same ordering — static loads before the boundary, dynamic after — or they break the cache
prefix for every trigger. Template-level ordering takes effect at the agent deployment layer.
Its expected benefit follows from the providers' documented prefix-caching semantics;
this project makes no direct before/after measurement claim for that ordering.

</details>

## Sourced requirement premises

New standard/full changes start with a pending `## Premise` in proposal.md and `premise_version: 1` in metadata. Record the problem, original source/reference, evidence/result, withdrawal condition and verification. `prospec validate proposal <change>` (or `--json`) checks readiness; `prospec status` routes incomplete premises to `prospec-explore`, then `prospec-new-story` updates the same proposal. Plan/tasks, forward status changes, verify recording and archive refuse before writing until ready; promoting a post-story change to standard/full checks the target scale too. Quick and backfill skip the full Premise. A retry linked to abandoned work still needs a substantive `retry_difference` at every scale. Metadata without the version remains legacy with a visible limitation. Missing metadata and unknown versions refuse.

Verification never relabels an `ai-proposed` origin. Reproducible bugs use evidence with steps, expected/actual behavior and a conclusion; this can shorten the interview. CLI validation checks structure, not source authenticity or evidence truth, and runs no reproduction steps. Auto-drafts remain pending until their premise is investigated.

## Plan and tasks verification

For `standard` and `full` changes, the plan verifier audits five dimensions of `plan.md` and `delta-spec.md`. Before a full audit can clear the plan, it checks every clause in every REQ’s Spec bullets, even if no edits were needed. False statements and contradictions require correction. Risk Assessment references advice and mitigations in `quality_log`. The tasks verifier audits four dimensions of `tasks.md`, including for `quick` changes. A factual error such as a misnamed function can require a correction even when the task structure is sound.

Both stations, including in `prospec-ff`, confirm only the preceding accepted report’s required fixes and the additions, edits and deletions since that version. Unchanged text can supply evidence. The plan verifier reclassifies only Spec clauses in scope. The Skill discloses whether it used a fresh delegate or two isolated phases in one context.

Advice alone needs no confirmation. New required fixes produce `WARN`. An unresolved fix or structural defect produces `FLAWS` and returns to full audit under the existing retry and escalation rules. Restart with a full audit if the story, scope or candidate changes, a sign-off changes behavior, or the previous version cannot be established.

By default each station can confirm once automatically after each full audit. If new required fixes remain at the [configured limit](../reference/configuration.md#workflow), the agent waits for your decision on the entire list before another check, even a replacement full audit. Correct known falsehoods. The verifier independently checks the reasons for any claimed false positive or risk decision. Each further confirmation with new required fixes needs a fresh decision. Advancement requires a current `PASS` or `WARN` with no outstanding corrections.

## Resuming a change

Run `prospec status` and read the next station and its gates together. The metadata status can stay the same while the next action changes. After story, switching scale cannot add or remove required planning stations.

| What you see | What to do |
|---|---|
| `PLAN_VERIFIER_PENDING` or `TASKS_VERIFIER_PENDING` | Run `prospec-plan` or `prospec-tasks` respectively. Each required station needs a recorded verifier PASS or WARN even without a human pause. A paused plan edited after the audit needs a new report. |
| `AWAITING_HUMAN_VERIFIER_DECISION` | Decide how to resolve every listed item. The agent records your decision with the next report using `--resolve-attempt` and `--resolution`. |
| `AWAITING_HUMAN_PLAN_SIGNOFF` | Choose a direction before verification or resolve a new decision. Waiting consumes no retry. |
| Status `tasks`, next `implement` | Start work on the unchecked code tasks. To finish, sync Knowledge and generated files, record tests with `prospec check --record-tests --change <name>`, then run `prospec change status implemented --change <name>`. |
| Review evidence is missing or stale | Run `prospec-review` on the current inputs. `prospec check --record-review` needs a PASS from the latest accepted review merge matching the code, delta-spec and `review.md`. |
| `VERIFY_GRADE_BELOW_BAR` | The latest grade of B, C or D blocks archive even if the status remains `verified`. Address the findings and run `prospec-verify` again to earn S or A. |
| `ESCALATE_TO_HUMAN` | Stop and review the reported cause. A grant permits one accepted attempt within the loop limit. At round five of the current review loop, only same-round corrections are available. If a new round is necessary, re-scope or abandon the change. |

## Scope changes during implementation

Keep the current status. If only a task is wrong, rewrite or remove it in `tasks.md` and record why. Leave unimplemented work unchecked. For a changed requirement, frozen scenario or direction, or any edit to the plan or delta-spec, the agent first asks for your explicit decision. Apply every relevant step below.

- **Requirements** — Update the plan and delta-spec, repeat the full plan audit and confirm required fixes. Renew any prior human sign-off before resuming.
- **Frozen scenarios** — Use `prospec change story <name> --amend-scenarios --reason "<text>" --expected-digest <sha256>`. For standard and full changes, amendments during story or plan preserve eligibility for S. From tasks onward they create a baseline gap that rules out S. Quick uses the proposal’s scenarios as its spec.
- **Direction** — If the direction no longer holds, abandon the change. Start a new story for a retry and explain what changed.

## Cascade and pauses

In cascading mode, `prospec-ff` advances as gates pass. It stops for unresolved questions, blocked gates, circuit breakers and the final Tastemaker sign-off. Individual station Skills outside the cascade end with a handoff based on `prospec status`.

For `standard` and `full`, set `workflow.pause_at: [plan]` to choose a direction before plan verification. A verified Premise with `source: ai-proposed` triggers this pause by default. For one run, `PROSPEC_PAUSE_AT` takes precedence. An empty value or `none` disables the routine pause. Use `none` on Windows.

In plan Phase 4, review the scope and assumptions. A single `standard` approach needs only a summary. When the issue, exploration or planning identifies two or more concrete approaches, plan.md compares them side by side, including any exclusions and their reasons. The agent shows the comparison before asking you to choose, including when you resume.

Alongside design, interface, state, advantages, risks, fit, estimates and reversal costs now and later, the table asks questions specific to this decision. For example, can you recover yesterday's settings after a bad update? A snapshot needs a surviving copy. An event log can replay the changes. The summary explains the trade-off, the evidence for the recommendation and when to switch. Only `full` or explicitly requested `standard` Best-of-N generates formal candidates and a separate metrics table.

If the agent recommends A and you choose B, the agent records your choice in `plan_directions`, finishes plan.md and delta-spec.md for B and verifies only B. After all corrections are confirmed, the agent can continue to tasks without another direction approval. Edits require current verification. A material change, such as dropping promised compatibility, requires a new decision. Changing direction starts a fresh full audit.

A general delegation leaves `workflow.always_escalate` decisions to you. The defaults cover re-scoping, Break-Glass overrides and breaking changes to existing requirements. At the final S/A handoff the agent presents the diff and evidence and needs explicit approval to commit, push or archive.

A station boundary is a context boundary. When `prospec status` names another station and your request ends at the current one, a station's handoff recommends starting that station in a new context: a station starts from `prospec status` and the change's artifacts, so `prospec status` in the new context resumes the in-progress change. When your request runs past the current station, the agent continues into that station in the same context. Your request decides only the context: a station's human gate, such as the plan sign-off or the sign-off before commit and archive, still stops the agent. Continuing in the same context stays allowed. A cascade runs its stations in the orchestrating context; ending it at a station boundary — your decision, not one of the cascade's own pauses above — lets each later station start in its own context. Exploration is the exception: `prospec-explore` writes no artifact, so its findings are handed to `prospec-new-story` in the same context.
