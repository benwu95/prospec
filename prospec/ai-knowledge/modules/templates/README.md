# Template Library

> Handlebars template library — 78 `.hbs` files across skills, references, agent-configs, change, init/knowledge.
<!-- prospec:module-readme-format 2026-09-01 -->

<!-- prospec:auto-start -->

## Key Files

| File | Purpose |
|------|---------|
| `_escalation-guidance.hbs` / `references/proposal-format.hbs` | CLI-owned abandon exit and same-issue retry difference before scale exemptions; lifecycle copies keep the separate terminal branch |
| `knowledge/*.hbs` (6) | `module-readme`, `index.md` + `_index-auto-block`, `raw-scan.md` (incl. the `Directories Without Source Files` evidence block), `module-map.yaml`, `feature-map.yaml` |
| `change/*.hbs` (5) | proposal / plan / delta-spec / tasks scaffolds, plus `auto-draft-proposal` (the drift-derived body `auto-draft.service` hands to `change-story.service`); metadata.yaml is serialized in `change-story.service`, not templated |
| `init/*.hbs` (10) | `prospec.yaml`, readme, Constitution, conventions, status-lifecycle, `prospec-check.yml` CI drift gate + its PR-comment workflow |
| `skills/prospec-*.hbs` (16) | Story/ff freeze baselines. Verify uses fixed inputs, per-REQ evidence and `verifyGrades` for caps and advisory scope |
| `skills/references/*.hbs` (27) | Reference documents (incl. `metadata-format`, `proposal-format`, `delegated-evidence-format`, `verify-backfill`, and `delegation-protocol` — the ONE Physical Receipt definition with the ticket flow, the human hand-off of a mutation, the no-ticket path, the threat model and the detection limits, deployed to review/verify/plan/tasks/ff with no capability branch, plus the review-only criteria selection and brief items; the nine other delegating surfaces only point at their station's copy) |
| `agent-configs/entry.md.hbs` (1) | Shared entry config; renders host-labelled explicit-invocation guidance from `invocation_guidance` while keeping `prospec-<name>` canonical and implicit discovery separate; registry shape follows `surfaces_skill_frontmatter`, and the Station Transition Protocol branches on `skill_lifecycle_persistent` (native invoke/re-invoke with a file fallback, or status-then-read) — the conservative branch is what an absent context renders. Station/checkpoint paths require `skill_path`; absent paths use sync/onboarding and status-resolved locations, and an empty invocation group renders onboarding instead of a host matrix |
| `references/config-example.yaml.hbs` (1) | Render `maxVerifierConfirmations` as in both rubrics. See bilingual ratchet docs. |

## Public API

- `prospec-plan.hbs` and `prospec-implement.hbs` load station-routed Playbook bodies at Startup item 6. `prospec-learn.hbs` still loads the full Playbook for its Sweep; `references/promotion-format.hbs` owns the `Stations` declaration, 300-token advisory cap, approved compact form and per-entry cleanup/approval rules. Rebuild the bundle and deployed skills after edits.
- No code API — pure `.hbs` resources, consumed via `renderTemplate(name, ctx)` / `registerPartial()` from `lib/template.ts`; `prospec print-template <path>` prints any bundled template raw.

## Dependencies

**Depends on:** none (pure resources, no imports)
**Used by:** `lib/template.ts` → `lib/*`, `services/*`, `tests`

## Modification Guide

1. **Edit a template** — modify the `.hbs`. Keep shared Skill prose bare; only the labelled host matrix may render a sigil. Entry path changes must cover both sync and provisional init contexts; init describes deployment locations without deploying Skills.
2. **Change index/README rendering** — edit `knowledge/module-readme.hbs` or `index.md.hbs`; sync context with `knowledge-update.service.ts` / `knowledge-init.service.ts`. Loading Strategy uses the shared partial when absent; Module README source details are L3 in both conventions copies.
3. **Add or change a skill / reference** — see [Skill Authoring](./skill-authoring.md), including quantitative baseline guidance, claim-authoring rules and reference-section cleanup. Archive consumes the CLI-reported module set; README semantic review remains skill judgment.
4. **Change a delegated-receipt gate** — edit `delegation-protocol.hbs` only (readable non-empty schema-valid file, a wait and a re-spawn count bounded by the rendered `DELEGATION_AWAIT`, disclosed degradation, zero-mock, the review/verify ticket flow and the hand-off of a mutation to the human, the threat model and detection limits — detection and preservation claimed, prevention and restoration never); the five skills and four references keep a one-line link to their station's copy plus their own schema/sink line — never a restated step, and never a capability branch (the guarantee is the CLI's, not a host's).

## Ripple Effects

- Review class filing pairs `prospec-review` Persistence with the review-only Spawn brief item in `delegation-protocol`. The Loop step 3 owns Class sweep, Fix ripple and Shape check; `review-format` defines structural predicates and the parallel-site lens points remediation to that step. Update those sources together. The external review-criteria rules sit in the same Spawn step — the orchestrator's criteria selection, then the brief item — and the `prospec-review` Review Lenses pointer names both; Harvest selects candidates by the brief's `External criterion:` marker (a contract compares the two literals) and archive Phase 4.5 and learn Collect point to that Harvest rule. Update those sources together.

- `module-readme.hbs` / `index.md.hbs` changes affect ALL knowledge output — guard with `knowledge-format.test.ts`; `skills/**` ripple is covered in the sub-module.

## Pitfalls

- New-story/ff determine scope before creation and reconcile it later. Archive/Knowledge guidance repairs unknown scope through CLI; committed changes remain part of semantic scope review. Metadata/review references separate extensible reads, reserved-key refusal and snapshot replacement; commands enter payloads unchanged and only artifact `Repro (JSON)` cells are encoded. Preserve legacy reads and reference self-containment.

- The shared delegation protocol distinguishes V1 exact equality from revised V2 scope: non-current local branches, including unused backup branches, are outside protection; required facts, current branches and stash retain their guards. Keep new-issue, recovery and ordinary-failure guidance scoped to protected state; topology proves neither actor attribution nor atomicity. Before changing CLI versions, end outstanding attempts through the authorized lifecycle, then use consistent versions for new tickets. Historical reasons remain readable; older CLIs may reject `non-current-branch`. No automatic acceptance or historical receipt rewriting follows. Preserve pointer-only consumers and token ceilings.

- Archive previews before reading core files, confirms names and groups judgment by source. Keep `archivePath`/`archiveIdentity` for summary, harvest and finalize. History/learn/retry use `history paths` and explicit legacy import. Abandon uses its own returned destination. Entry configs inherit artifact scope from `language-policy.ts`.

- New-story/ff review abandoned reasons and author `retry_difference` before scale exemptions. Lifecycle copies distinguish quick selection (Draft-First autonomous, interactive human-confirmed, auto-draft machine-assigned) and all seven `CHANGE_STATUSES`, including terminal `abandoned`; stations/sign-off add no statuses. The metadata field table lists scale writers without selection preconditions; new-story owns the selection modes. Synchronize copies, bundle and deployments without raising startup ceilings.

- `_premise.hbs` is the shared pending proposal mapping. Proposal-format owns the contract; new-story/ff ground confirmed Why in traceable evidence, and explore hands missing evidence to new-story in the same context to update the same proposal, keeping status/scenarios. `source` remains the original origin after verification. Interactive prompts ask only for missing decisions, reusing supplied name, scale and tracker inputs.

- `_escalation-guidance.hbs` is the shared CLI-owned escalation instruction for plan/tasks/review/verify/ff/archive and the cascade-protocol/circuit-breaker references. Its abandon section reports the manifest count and unrestored work tree, presents the human restoration choice and requires explicit authorization, reusing a prior decision. A report warning never authorizes a retry; only an explicit human reason can grant one event/station attempt. Keep the rubric, cascade and metadata descriptions aligned.

- Stage new inputs before Knowledge stamps and evidence. Tracked edits need no staging. Follow `agent-configs/entry.md.hbs`. Implement and promote-backfill sync Knowledge, counts and generated assets before recording tests. Gate scoped command guidance on `{{#if scoped_test_command}}` and full-run reuse guidance on `{{#if full_run_reuse}}`. Verify Step 0 may reuse certified, target-enumerated full `test_evidence` under Knowledge exclusion, `reuse_full_run` or change scope. Keep full context checks, V4 scoped Knowledge grading and pre-merge CI. Reassess after stamping. Explicit record-tests always executes when runnable. Align lifecycle, cascade and backfill guidance with S/A stamp checks.
- Keep implement and review on CLI test gates and `project-test-runner` queues. Use `reviewLimits` defaults and `review-format` for focused eligibility and failure metrics. Review, ff and cascade stop at the first clean full or focused round after gates. Fix all open minors in a required batch. Merge records counts, `change log` closes and audits. Only clean review stamps the baseline. Implement routes overturned scope to `scope-change`.
- Verify Error Handling separates unavailable skips, uncertified-attempt failures and required-input refusal; its section-scoped table guard pins those distinct remedies.
- Archive's graduation reference owns refusal-specific remedies and fence-aware placement; the skill points to it. Both graduation and delta-spec authoring references distinguish active-body replacement from struck-only insertion with preserved history; section-scoped contracts pin these boundaries.

- Variables are NOT compile-checked — a typo or `undefined` array yields silent empty output.
- Template prose that describes CLI behavior is a claim under test (see `_conventions.md` § Skill and Documentation Authoring): raw-scan's disclosure block must state that the no-module fallback can still admit the listed directories, and `prospec-knowledge-generate` Step 3 must keep both the draft characterization and the propose→confirm write-back — `knowledge-format`/`skill-format` pin each.
- Shipped fixed guidance must stand alone in downstream projects: no repository-specific governance IDs, source-file authority, feature inventory or prescribed test directories. `skill-format` scans every bundled source (including partials) and renders non-partials with neutral project data; `bundled-templates-sync` owns source/key/byte parity. Generic AUTH/API examples, unbound PB tokens, public commands and official installation links remain valid. These guards detect ID/package/topology patterns, not arbitrary semantic leakage; review prose separately. Downstream interpolation stays unfiltered.
- All templates are English-only (REQ-TEMPLATES-073); document language comes from the Constitution Language Policy — `entry.md.hbs` renders its scope from the six keys `entryLanguageContext` returns (`language_*` and `trust_zone_*`, spread by BOTH render sites — missing key → empty, not an error) and branches single-zone / two-zone on `language_single_zone` + `trust_zone_is_english`; the `_language-policy` partial and the graduation references read `trust_zone_language` from the same spread, and `review-format`'s Summary AND evidence prose follow the artifact language while enums/paths/`repro` stay English. That reference and `prospec-review`'s own Persistence paragraph both restate `lib/review-merge`'s identity rule — the skill body is read FIRST, so all three move together or the reviewer is taught the stale one. Never quote literal mustaches in prose.
- Values reaching YAML frontmatter scalars must be pre-escaped by the caller (`escapeYamlScalar`); scanned or manifest-derived text reaching a markdown code span must be pre-rendered by the caller (`lib/markdown-fences`' `toInlineCodeSpan`). Templates compile with `noEscape`, so a backtick in a path closes its own span and spills the remainder as prose into a file an agent reads and acts on — and a manifest-derived value (a `package.json` `main`, a version specifier) can carry a NEWLINE, which ends the span's paragraph outright and lets a forged `##` heading render for real; the helper collapses those. In `raw-scan.md` every code-span interpolation goes through the guard; `module-readme.hbs` consumes guarded `path_display`/`name_display` too. The Directory Tree is the one exemption: its fenced block visibly escapes CR/LF, and every line ends in `/`, so no name can close the fence.
- The `test_command` comments in `init/prospec.yaml.hbs` and `references/config-example.yaml.hbs` carry a platform contract: no shell (so no pipes/`&&`/redirection) and, on Windows, no `.cmd`/`.bat` shim. Both copies must state it — `lib/test-runner` enforces it and reports an honest skip when violated — and the config-example's example VALUE must itself satisfy it (`node --test`, shim-free), never contradict its own comment.
- Editing a shipped `.hbs` takes two steps: `pnpm bundle`, then sync from source (`npx tsx src/cli/index.ts agent sync`) — `pnpm exec prospec` resolves to the globally installed binary and silently deploys the released templates. `pnpm bundle` also regenerates `src/lib/bundled-templates.ts`, so a pure `.hbs` change makes **lib** source-touched too — stamp lib's knowledge (it surfaces as a `stamp-only` module in `prospec knowledge update --change`).
- Archive Phase 3.6 records initial product outcomes; Phase 3.7 finalizes after semantic graduation, then checks final counters and the product map. Explicit deprecation permits body-derived zero counters only with complete registered slices. Distinguish readiness/reconciliation refusals from product declines (near-miss heading / unclosed fence / absent `specs/features/`); repair the named input and re-run finalize. A product decline leaves synchronization incomplete; partial I/O failures retain completed writes and reported paths.
- `prospec-knowledge-update` 3a has the agent cite only REQ IDs a Feature Spec already defines (this change's added or modified requirements are described, not cited) and confirm `req-references` before the 3e stamp.
- The modules the pre-validation sync tells an agent to stamp are the modules `prospec knowledge update --change` reports as created or README-pending ∪ `metadata.related_modules` ∪ the modules a working-tree diff attributes through the module map (generated artifacts included).
- `_human-decision.hbs` owns reversal cost, recommendation evidence, when alternatives win, stated stop conditions and the cost of stopping after repeated non-convergence. Only the cascade Tastemaker and `references/human-decision.hbs` expand it. The reference owns plan comparisons, responses and delegation. Count concrete approaches independently of formal candidates. Check the reference ceiling.
- Plan, ff and cascade resolve choices before audit. Phase 4 compares concrete approaches. Only Best-of-N adds metrics. Require explicit authorization for selection or bypass. Phase 6 confirms mandatory fixes and checks Specs. Continue without a second prompt unless commitments change.
- The quickstart / upgrade localization step names BOTH `skill_triggers` and `skill_exclusions` (the scaffold prints two blocks) — a section-scoped contract pins the sentence, so dropping one key silently mis-describes the CLI.
- Dual-copy documents: status-lifecycle lives in BOTH `init/status-lifecycle.md.hbs` and `prospec/ai-knowledge/_status-lifecycle.md`, module-README conventions in BOTH `init/module-readme-conventions.md.hbs` and `prospec/ai-knowledge/_module-readme-conventions.md` — edit both. status-lifecycle's `## What each gate checks` AND `## Gates` are machine-compared between the copies (the only whole-section equality) and its `## Station order` chain, `## Light-scale artifact matrix` and `## Provenance audit scope` table are compared against `SDD_STATIONS` / `SCALE_FORBIDDEN_ARTIFACTS` / `PROVENANCE_AUDITED_STATUSES` in BOTH copies (`skill-format.test.ts`). The conventions pair's core block IS byte-compared; only its user-block registry is unguarded, so a one-sided edit THERE is silent. Pin both missing-report codes and remedies across lifecycle copies, cascade gates and bilingual CLI references.

## Sub-Modules

- [Skill Authoring](./skill-authoring.md) — the skills, shared partials and references contract and its `agent sync` deployment

<!-- prospec:auto-end -->

<!-- prospec:user-start -->
<!-- prospec:user-end -->
