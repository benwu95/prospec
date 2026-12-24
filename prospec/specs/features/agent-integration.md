---
feature: agent-integration
status: active
last_updated: 2026-12-24
story_count: 26
req_count: 118
---

# Agent Integration

## Who & Why

Serves developers who use Prospec together with a variety of AI Agents (Claude Code, Antigravity CLI, Copilot, etc.). Project initialization detects installed AI CLI tools; Agent Integration generates configuration and SDD Skill files for the agents configured in `.prospec.yaml`, so that AI Agents operate within Prospec's structured development workflow. Through three-layer Progressive Disclosure and a language-neutralization mechanism, it ensures Skills work correctly across different Agents and language environments.

## Slices

- [US-448: Consistent behavioral claims across authored and generated surfaces](./agent-integration/us-448.md)

- [US-445: Skill boundaries and localized exclusions](./agent-integration/us-445.md)
- [US-446: One registry behind every station reference map](./agent-integration/us-446.md)
- [US-447: Capability-aware station entry](./agent-integration/us-447.md)

- [US-400–US-402](./agent-integration/us-400.md)
- [US-410–US-430](./agent-integration/us-410.md)
- [US-431–US-433](./agent-integration/us-431.md)
- [US-434–US-438](./agent-integration/us-434.md)
- [US-439–US-444](./agent-integration/us-439.md)



#### REQ-AGNT-040: Candidate Evaluation Reference
- WHEN `agent-sync` runs, THEN `candidate-evaluation.hbs` is rendered to `references/candidate-evaluation.md` under `prospec-plan`

---


#### REQ-TESTS-084: Contract Tests for Candidate Architecture Selection
Contract tests in `skill-format.test.ts` for candidate evaluation reference and prospec-plan integration.
- WHEN contract tests run, THEN verify `candidate-evaluation.md` registration, token budget within `reference_per_file`, Startup Loading cache isolation, and prospec-plan Phase 4 candidate selection instructions

---


#### REQ-TEMPLATES-194: L0 Station Transition Protocol in entry config
The generated entry config states a capability-aware Station Transition Protocol that loads the selected station's instructions before any station action, on every transition and re-entry.
- WHEN agent sync renders entry.md.hbs, THEN Working with This Project instructs the agent to run prospec status for the canonical skill identity and current map, invoke or reinvoke through the native skill mechanism for persistent-reattach, and use status-then-file-read for tool-output, unknown or unavailable native loading before station checks.
- WHEN the protocol identifies a skill file, THEN it uses the resolved deployment path exposed as the separate status fallback field, never a hardcoded installation directory, and names no harness-specific tool or plugin agent type.
- WHEN prior-context memory is used to guess a station's constraints, THEN the protocol forbids skipping the required reload or reinvocation, entry gates or applicable reference reads.
- WHEN the protocol describes advancing to a station, THEN it states that a station boundary is a context boundary — the station starts from `prospec status` and the change's artifacts — that, unless a cascade or the developer's request runs past the boundary, entering it in a new context is preferred, the `prospec status` `context:` line included, that such a request decides only the context and never passes a station's human gate, and that after exploration the next step stays in the same context, because exploration writes no artifact.

---


#### REQ-TEMPLATES-215: verify-backfill Reference Extraction and On-Demand Loading
`prospec-verify.hbs` delegates `scale: backfill` logic to `references/verify-backfill.hbs` on demand.
- WHEN `metadata.scale: backfill` is verified, THEN the skill instructs the agent to read `references/verify-backfill.md` before Verification
- WHEN `metadata.scale` is standard, full, or quick, THEN the skill loads no backfill variant logic
- WHEN the skill body would otherwise inline a `scale: backfill` rule, THEN that rule lives only in `references/verify-backfill.md` and the skill keeps a single pointer

---


#### REQ-TEMPLATES-216: spec-graduation Reference Extraction for Archive Phase 3.5
`prospec-archive.hbs` delegates Phase 3.5 worklist semantics and graduation rules to `references/spec-graduation.hbs`.
- WHEN `prospec-archive` enters Phase 3.5, THEN it instructs reading `references/spec-graduation.md`
- WHEN Phase 3.5 worklist semantics or graduation rules are needed, THEN they live only in `references/spec-graduation.md`, not inlined in the skill body

---


#### REQ-TEMPLATES-217: Consolidated Tastemaker Commit Prompt Single Source
`cascade-protocol.hbs` serves as the single source for the Tastemaker commit prompt.
- WHEN verify or ff prompts for feature commit, THEN it cites `references/cascade-protocol.md`
- WHEN the commit prompt definition is grepped across templates, THEN it exists in exactly one template

---


#### REQ-TEMPLATES-218: Trimming and Table Simplification for Over-Budget References
The named references render within the shipped `reference_per_file` budget in `DEFAULT_KNOWLEDGE_TOKEN_BUDGET`.
- WHEN `promotion-format.md`, `drift-report-format.md`, `metadata-format.md`, or `delta-spec-format.md` is rendered, THEN its token count does not exceed the shipped `reference_per_file` budget
- WHEN `prospec check` runs, THEN `knowledge-size` introduces no new reference-budget WARN (the pre-existing MIT-vendored `review-lenses-content.md` is out of scope)

---


#### REQ-TEMPLATES-219: Verifier Rubric Scaffold Partial and Kind Definition Freeze Citation
Verifier rubrics share a common partial scaffold and respect frozen kind definitions.
- WHEN `plan-verifier-rubric.md` and `tasks-verifier-rubric.md` are rendered, THEN both include `_verifier-rubric-base`
- WHEN `tasks-verifier-rubric.md` audits task kinds, THEN it cites `references/tasks-format.md §4`

---


#### REQ-TEMPLATES-220: Skill Body Chapter Outlines Reduced to Headings
Skill bodies maintain concise chapter title outlines pointing to format references.
- WHEN `prospec-plan.md`, `prospec-tasks.md`, and `prospec-new-story.md` are rendered, THEN format sections are bullet titles citing their format references

---


#### REQ-AGNT-042: New References and Factual Counts
- WHEN `prospec agent sync` runs, THEN `references/verify-backfill.md` and `references/spec-graduation.md` are deployed under their respective skill directories
- WHEN `pnpm counts:check` runs, THEN all template and reference counts are in sync

---


#### REQ-TYPES-092: Host Invocation Profile and Shared Guidance Reducer
`AgentConfig` declares a closed `InvocationProfile` for each `ValidAgent`, while `prospec-<name>` remains the canonical Skill identity.

- WHEN a new valid agent is registered, THEN its invocation profile is required and type-exhaustively handled
- WHEN agents share an output signature, THEN `mergeGroupInvocationGuidance` produces their complete, deduplicated, canonical-order guidance
- WHEN the reducer receives no agents, THEN it produces no assumed host-specific invocation guidance

---


#### REQ-TEMPLATES-225: Canonical Skill References and Host Invocation Matrix
Shipped workflow prose uses bare `prospec-<name>` for canonical Skill references.

- WHEN rendered prose presents a host-specific explicit invocation example, THEN it labels the applicable host and may render that host's supported syntax
- WHEN an entry config is generated, THEN it renders the complete host invocation matrix from `invocation_guidance`
- WHEN documentation describes invocation, THEN both root READMEs present equivalent host guidance and preserve implicit discovery through Skill descriptions and triggers

---


#### REQ-TESTS-109: Invocation Syntax and Implicit Discovery Contract Coverage
The test suite protects canonical identity, host-specific explicit invocation, and implicit Skill discovery as separate contracts.

- WHEN an invocation profile, group reducer, ordering rule, or empty-input fallback regresses, THEN a unit or service test fails
- WHEN an unclassified sigil enters shared prose, or a concrete host example is lost, THEN a section-scoped contract test fails
- WHEN templates, bundled templates, deployed artifacts, descriptions, or localized triggers drift, THEN the corresponding artifact or contract guard fails

---


#### REQ-TEMPLATES-230: Concise bilingual reader entry and categorized docs
The repository's English and Traditional Chinese root READMEs are an equivalent concise reader entry. Detailed documentation lives in Markdown pages under `docs/`, grouped by kind — a getting-started tutorial, concepts, how-to guides and reference — as English / Traditional Chinese pairs: every English page has a Traditional Chinese twin and every Traditional Chinese page has an English original. The English docs index lists every other English page and the Traditional Chinese docs index lists every other Traditional Chinese page.
- WHEN entering either README, THEN readers find purpose, audience, installation and the first change, and reach the core workflow, capability limitations, command reference and configuration through links to the docs pages
- WHEN either root README grows past 200 lines, THEN a contract test fails
- WHEN a docs page is added in either language, THEN its twin in the other language exists with the same heading structure, and each language's docs index lists the page in that language
- WHEN a root README, the contributor guide or a docs page links inside the repository, THEN the link is a file-relative path whose target exists with the exact case, and its `#anchor`, when present, resolves to a heading of the target
- WHEN describing guarantees, THEN accurately attribute CLI-enforced schema/per-target checks, skill-directed gates and model judgment, including quick Knowledge impact review; do not claim broader model reliability than the recorded evaluation demonstrates.
- WHEN moving detailed content, THEN maintain bilingual parity and keep canonical skill identity and host-specific invocation guidance intact
- WHEN looking up project configuration, THEN a dedicated bilingual Configuration Reference presents supported fields in grouped tables with their types, defaults or required conditions, and purpose or constraints; CLI command behavior links to these field definitions.

---


## Edge Cases

- No AI CLI detected during init: list supported agents for selection; agent sync requires at least one configured agent and otherwise refuses with configuration guidance
- Write failure (disk full, insufficient permissions): atomic write, preserving the original file on failure
- A new Agent platform not yet supported: gracefully skip and note that support is coming
- Skill template syntax error: preserve the previously deployed version when rendering fails
- `skill_triggers` pointing at a nonexistent skill: warn and skip (still output to stderr in quiet mode), without interrupting the sync
- Custom trigger words or a language string containing quotes/newlines: after escaping, the frontmatter is still valid YAML
- An existing project (no `artifact_language`) re-running sync: treated as English, backward-compatible

## Success Criteria

- **SC-1**: `prospec agent sync` generates configuration for all configured agents, or the configured agent selected by `--cli`
- **SC-2**: The deployed Skills stay consistent with the source .hbs templates
- **SC-3**: AI Knowledge saves 70%+ of token consumption
- **SC-4**: All Skills pass the language-neutrality contract test

## Maintenance Rules

1. **Replace-in-Place**: MODIFIED requirements are replaced directly with the latest state
2. **Functional Grouping**: New requirements are inserted into the corresponding functional group
3. **No Inline Provenance**: Historical traceability lives only in the Change History
4. **Deprecation over Deletion**: Removed requirements are moved to the Deprecated section

## Deprecated Requirements

#### ~~Gemini CLI Target~~
**Removed**: 2026-06-06 | **Change**: migrate-gemini-to-antigravity
**Reason**: Gemini CLI was retired on 2026-06-18. Its target (id `gemini`, `.gemini/skills`, `GEMINI.md`, detection `~/.gemini`) is fully removed and replaced by the Antigravity CLI Target (REQ-AGNT-016).

## Change History

| Date | Change | Impact | Stories/REQs |
|------|--------|--------|-------------|
| 2026-12-24 | decouple-template-test-order | ADDED REQ-LIB-125; ADDED REQ-TESTS-180 | REQ-LIB-125, REQ-TESTS-180 |
| 2026-12-23 | guard-release-owned-versions | MODIFIED REQ-TEMPLATES-160 | REQ-TEMPLATES-160 |
| 2026-12-11 | continue-context-by-request-scope | MODIFIED REQ-TEMPLATES-194 | REQ-TEMPLATES-194 |
| 2026-12-10 | mark-station-context-boundaries | MODIFIED REQ-TEMPLATES-194 | REQ-TEMPLATES-194 |
| 2026-11-05 | replace-design-station | MODIFIED REQ-AGNT-013; MODIFIED REQ-SKILL-012; MODIFIED REQ-AGNT-033; MODIFIED REQ-TESTS-053; MODIFIED REQ-TESTS-029; MODIFIED REQ-TYPES-035; MODIFIED REQ-TEMPLATES-147; MODIFIED REQ-TESTS-103; MODIFIED REQ-TEMPLATES-160; MODIFIED REQ-TYPES-099; MODIFIED REQ-TESTS-119 | REQ-AGNT-013, REQ-SKILL-012, REQ-AGNT-033, REQ-TESTS-053, REQ-TESTS-029, REQ-TYPES-035, REQ-TEMPLATES-147, REQ-TESTS-103, REQ-TEMPLATES-160, REQ-TYPES-099, REQ-TESTS-119 |
| 2026-11-05 | align-setup-diagnostics | MODIFIED REQ-TEMPLATES-233 | REQ-TEMPLATES-233 |
| 2026-11-02 | backfill-doc-drift-agent-integration | MODIFIED REQ-AGNT-001; MODIFIED REQ-AGNT-006; MODIFIED REQ-AGNT-005; MODIFIED REQ-TEMPLATES-073; MODIFIED REQ-AGNT-020; MODIFIED REQ-TYPES-033; MODIFIED REQ-TEMPLATES-151; MODIFIED REQ-TEMPLATES-160; MODIFIED REQ-TEMPLATES-218 | REQ-AGNT-001, REQ-AGNT-006, REQ-AGNT-005, REQ-TEMPLATES-073, REQ-AGNT-020, REQ-TYPES-033, REQ-TEMPLATES-151, REQ-TEMPLATES-160, REQ-TEMPLATES-218 |
| 2026-11-01 | add-req-language-gate-rules | MODIFIED REQ-SKILL-012 | REQ-SKILL-012 |
| 2026-10-14 | extract-config-reference | MODIFIED REQ-TEMPLATES-230 | REQ-TEMPLATES-230 |
| 2026-10-11 | unify-review-lenses | MODIFIED REQ-TEMPLATES-084; MODIFIED REQ-TEMPLATES-232 | REQ-TEMPLATES-084, REQ-TEMPLATES-232 |
| 2026-10-10 | remove-stale-skill-count-claims | MODIFIED REQ-TESTS-029; MODIFIED REQ-TEMPLATES-143 | REQ-TESTS-029, REQ-TEMPLATES-143 |
| 2026-10-10 | remove-stale-spec-claims | MODIFIED REQ-AGNT-015; MODIFIED REQ-AGNT-022; MODIFIED REQ-AGNT-037; MODIFIED REQ-AGNT-023; MODIFIED REQ-TYPES-032; MODIFIED REQ-TYPES-035; MODIFIED REQ-SERVICES-030; MODIFIED REQ-AGNT-039; MODIFIED REQ-AGNT-040; MODIFIED REQ-AGNT-041; MODIFIED REQ-AGNT-042 | REQ-AGNT-015, REQ-AGNT-022, REQ-AGNT-037, REQ-AGNT-023, REQ-TYPES-032, REQ-TYPES-035, REQ-SERVICES-030, REQ-AGNT-039, REQ-AGNT-040, REQ-AGNT-041, REQ-AGNT-042 |
| 2026-10-10 | correct-readme-split-claims | MODIFIED REQ-TEMPLATES-230; MODIFIED REQ-AGNT-003; MODIFIED REQ-AGNT-024; MODIFIED REQ-AGNT-026; MODIFIED REQ-AGNT-031; MODIFIED REQ-TYPES-032; MODIFIED REQ-TYPES-035 | REQ-TEMPLATES-230, REQ-AGNT-003, REQ-AGNT-024, REQ-AGNT-026, REQ-AGNT-031, REQ-TYPES-032, REQ-TYPES-035 |
| 2026-10-09 | slim-readme-into-docs | MODIFIED REQ-TEMPLATES-230; MODIFIED REQ-AGNT-036; MODIFIED REQ-TESTS-040; MODIFIED REQ-TEMPLATES-233; MODIFIED REQ-TESTS-119; MODIFIED REQ-AGNT-043; MODIFIED REQ-AGNT-024; MODIFIED REQ-AGNT-026 | REQ-TEMPLATES-230, REQ-AGNT-036, REQ-TESTS-040, REQ-TEMPLATES-233, REQ-TESTS-119, REQ-AGNT-043, REQ-AGNT-024, REQ-AGNT-026 |
| 2026-10-04 | align-skill-guidance | MODIFIED REQ-AGNT-035 | REQ-AGNT-035 |
| 2026-10-04 | reassess-canonical-claims | MODIFIED REQ-TEMPLATES-241; MODIFIED REQ-TEMPLATES-084; MODIFIED REQ-TEMPLATES-221; REMOVED REQ-TYPES-109; REMOVED REQ-SERVICES-125; REMOVED REQ-TESTS-129 | REQ-TEMPLATES-241, REQ-TEMPLATES-084, REQ-TEMPLATES-221, REQ-TYPES-109, REQ-SERVICES-125, REQ-TESTS-129 |
| 2026-10-02 | audit-knowledge-spec-claims | MODIFIED REQ-TYPES-109 | REQ-TYPES-109 |
| 2026-09-29 | audit-shipped-skill-claims | MODIFIED REQ-TEMPLATES-221; MODIFIED REQ-TEMPLATES-143; MODIFIED REQ-TYPES-109; MODIFIED REQ-TESTS-129 | REQ-TEMPLATES-221, REQ-TEMPLATES-143, REQ-TYPES-109, REQ-TESTS-129 |
| 2026-09-29 | add-canonical-claims | ADDED REQ-TYPES-109; ADDED REQ-SERVICES-125; ADDED REQ-TEMPLATES-241; ADDED REQ-TESTS-129; MODIFIED REQ-TEMPLATES-084 | REQ-TYPES-109, REQ-SERVICES-125, REQ-TEMPLATES-241, REQ-TESTS-129, REQ-TEMPLATES-084 |
| 2026-09-27 | isolate-detect-preserve-delegates | ADDED REQ-AGNT-044; MODIFIED REQ-TEMPLATES-232; MODIFIED REQ-TESTS-119; MODIFIED REQ-AGNT-030; MODIFIED REQ-TEMPLATES-147; MODIFIED REQ-AGNT-022 | REQ-AGNT-044, REQ-TEMPLATES-232, REQ-TESTS-119, REQ-AGNT-030, REQ-TEMPLATES-147, REQ-AGNT-022 |
| 2026-09-18 | internalize-skill-budgets | MODIFIED REQ-AGNT-035 | REQ-AGNT-035 |
| 2026-09-17 | enter-host-skill-stations | ADDED REQ-TYPES-100; ADDED REQ-TEMPLATES-233; MODIFIED REQ-TEMPLATES-194; MODIFIED REQ-TYPES-085 | REQ-TYPES-100, REQ-TEMPLATES-233, REQ-TEMPLATES-194, REQ-TYPES-085 |
| 2026-09-16 | generate-station-reference-map | ADDED REQ-TYPES-099; ADDED REQ-TEMPLATES-232; ADDED REQ-TESTS-119; MODIFIED REQ-AGNT-030 | REQ-TYPES-099, REQ-TEMPLATES-232, REQ-TESTS-119, REQ-AGNT-030 |
| 2026-09-16 | enrich-help-and-skill-descriptions | ADDED REQ-TYPES-097; ADDED REQ-SERVICES-110; ADDED REQ-TEMPLATES-231; ADDED REQ-AGNT-043; ADDED REQ-TESTS-117; MODIFIED REQ-AGNT-031; MODIFIED REQ-AGNT-033; MODIFIED REQ-AGNT-036; MODIFIED REQ-CLI-027; MODIFIED REQ-SERVICES-066 | REQ-TYPES-097, REQ-SERVICES-110, REQ-TEMPLATES-231, REQ-AGNT-043, REQ-TESTS-117, REQ-AGNT-031, REQ-AGNT-033, REQ-AGNT-036, REQ-CLI-027, REQ-SERVICES-066 |
| 2026-09-07 | reduce-workflow-context | ADDED REQ-TEMPLATES-230 | REQ-TEMPLATES-230 |
| 2026-09-02 | support-native-language-trust-zone | MODIFIED REQ-TEMPLATES-151; MODIFIED REQ-AGNT-020; MODIFIED REQ-SKILL-012; MODIFIED REQ-TEMPLATES-121; MODIFIED REQ-TEMPLATES-152 | REQ-TEMPLATES-151, REQ-AGNT-020, REQ-SKILL-012, REQ-TEMPLATES-121, REQ-TEMPLATES-152 |
| 2026-09-01 | standardize-module-readme-format | MODIFIED REQ-TEMPLATES-121; MODIFIED REQ-SERVICES-089 | REQ-TEMPLATES-121, REQ-SERVICES-089 |
| 2026-09-01 | require-v2-cli-for-skills | MODIFIED REQ-TEMPLATES-160 | REQ-TEMPLATES-160 |
| 2026-08-31 | retire-legacy-index-migration | MODIFIED REQ-TEMPLATES-121 | REQ-TEMPLATES-121 |
| 2026-08-31 | decouple-skill-invocation-syntax | ADDED REQ-TYPES-092; ADDED REQ-TEMPLATES-225; ADDED REQ-TESTS-109; MODIFIED REQ-AGNT-034 | REQ-TYPES-092, REQ-TEMPLATES-225, REQ-TESTS-109, REQ-AGNT-034 |
| 2026-08-30 | eliminate-dangling-reference-pointers | ADDED REQ-TEMPLATES-221; ADDED REQ-TESTS-103 | REQ-TEMPLATES-221, REQ-TESTS-103 |
| 2026-08-30 | split-and-trim-references | ADDED REQ-TEMPLATES-215; ADDED REQ-TEMPLATES-216; ADDED REQ-TEMPLATES-217; ADDED REQ-TEMPLATES-218; ADDED REQ-TEMPLATES-219; ADDED REQ-TEMPLATES-220; ADDED REQ-AGNT-042 | REQ-TEMPLATES-215, REQ-TEMPLATES-216, REQ-TEMPLATES-217, REQ-TEMPLATES-218, REQ-TEMPLATES-219, REQ-TEMPLATES-220, REQ-AGNT-042 |
| 2026-08-27 | add-reuse-single-source-gate | MODIFIED REQ-TEMPLATES-084 | REQ-TEMPLATES-084 |
| 2026-08-20 | capture-session-corrections | ADDED REQ-TEMPLATES-197; ADDED REQ-TESTS-095 | REQ-TEMPLATES-197, REQ-TESTS-095 |
| 2026-08-20 | situationally-aware-station-transitions | ADDED REQ-TEMPLATES-194 | REQ-TEMPLATES-194 |
| 2026-08-19 | tasks-contract-dag-verification | ADDED REQ-AGNT-041 | REQ-AGNT-041 |
| 2026-08-19 | select-plan-candidates | ADDED REQ-AGNT-040; ADDED REQ-TESTS-084 | REQ-AGNT-040, REQ-TESTS-084 |
| 2026-08-18 | plan-shift-left-verifier | ADDED REQ-AGNT-039 | REQ-AGNT-039 |
| 2026-08-14 | enforce-group-render-merge | ADDED REQ-TYPES-085; MODIFIED REQ-TYPES-059; MODIFIED REQ-AGNT-034 | REQ-TYPES-085, REQ-TYPES-059, REQ-AGNT-034 |
| 2026-08-13 | guard-canonical-doc-drift | ADDED REQ-SERVICES-089; MODIFIED REQ-TEMPLATES-121 | REQ-SERVICES-089, REQ-TEMPLATES-121 |
| 2026-08-07 | measure-all-load-surfaces | MODIFIED REQ-AGNT-035 | REQ-AGNT-035 |
| 2026-07-30 | add-harness-capability-flags | ADDED REQ-TYPES-071; ADDED REQ-AGNT-038; ADDED REQ-TEMPLATES-167; ADDED REQ-TESTS-063 | REQ-TYPES-071, REQ-AGNT-038, REQ-TEMPLATES-167, REQ-TESTS-063 |
| 2026-07-30 | restore-cli-first | ADDED REQ-CLI-027; ADDED REQ-TEMPLATES-160; MODIFIED REQ-AGNT-012; MODIFIED REQ-TEMPLATES-158; MODIFIED REQ-TEMPLATES-108; MODIFIED REQ-TEMPLATES-121 | REQ-CLI-027, REQ-TEMPLATES-160, REQ-AGNT-012, REQ-TEMPLATES-158, REQ-TEMPLATES-108, REQ-TEMPLATES-121 |
| 2026-07-14 | add-metadata-format-reference | ADDED REQ-AGNT-037 (`getSkillReferences` registers `metadata-format` for new-story/ff, agent sync deploys self-contained, references dir count derived from the map) | US-401; REQ-AGNT-037 (ADDED) |
| 2026-07-03 | migrate-skill-contract-to-vitest | verify-skills.sh's 28 generation contracts moved into a vitest real-temp-dir; counts derived from `getSkillReferences`/`SKILL_DEFINITIONS`, status-lifecycle changed to a named-set contract; removed the bash script + `verify:skills` + README references | US-437; REQ-TESTS-038/039/040, REQ-AGNT-030 (ADDED) |
| 2026-07-01 | implement-hierarchical-index | ADDED REQ-AGNT-029 | US-436, REQ-AGNT-029 |
| 2026-02-04 | mvp-initial | Established agent sync, supporting 4 Agents | US-400~402, REQ-AGNT-001~012 |
| 2026-02-04 | skill-autonomy | Skills autonomously create scaffolding | REQ-AGNT-012 |
| 2026-02-09 | add-archive-system | Added the archive skill definition | REQ-TYPES-011 |
| 2026-02-09 | add-knowledge-update | Added the knowledge-update skill | REQ-TYPES-011 |
| 2026-02-16 | add-design-phase | Added prospec-design + 6 reference mappings | REQ-TYPES-011, REQ-AGNT-013 |
| 2026-03-01 | remove-skill-language-directives | Skill language neutralization | US-410, REQ-SKILL-009~010 |
| 2026-03-02 | v2-product-first migration | Migrated to the feature spec format | All |
| 2026-06-04 | skill-alignment (PR #2) | Skill reference paths aligned to each agent skill dir + self-contained skills (removed 8 legacy ref templates) | REQ-AGNT-014~015 (ADDED) |
| 2026-06-06 | migrate-gemini-to-antigravity | Gemini→Antigravity; codex/copilot converged on .agents/skills + AGENTS.md (single entry template, removed the instructions format); shared-output dedup; dynamic CLI list | REQ-AGNT-016/017/018 (ADDED), REQ-AGNT-002/004 (MODIFIED), Gemini Target (REMOVED) |
| 2026-06-11 | reorder-stable-prefix-loading | Startup Loading static-first reordering (BL-020): [STABLE]/[DYNAMIC] annotation, set invariance, entry config stability check | US-430, REQ-TEMPLATES-080~082 (ADDED) |
| 2026-06-11 | add-init-language-policy | Artifact English baseline; trigger words synthesis + skill_triggers injection; entry language declaration; Language Policy partial | US-411~412; REQ-TEMPLATES-073, REQ-SKILL-011~012, REQ-AGNT-019~021 (ADDED), REQ-SKILL-009 (MODIFIED) |
| 2026-06-14 | fix-archive-sibling-reference | prospec-archive self-contains promotion-format (removed the only cross-skill sibling-dir reference, added a contract guard); single source is still promotion-format.hbs | REQ-AGNT-015 (MODIFIED) |
| 2026-06-14 | vendor-engineering-heuristics | verify/review self-contain vendored MIT engineering-heuristic references (debug-recovery triage + three-lens criteria), zero runtime external dependency, full MIT notice + SHA, README See Also (not a dependency) | REQ-TEMPLATES-084, REQ-TEMPLATES-208, REQ-TEMPLATES-210, REQ-AGNT-022 (ADDED) |
| 2026-06-15 | add-quickstart-command | excludeFromEntryConfig onboarding skill (excluded from entry, SKILL.md still deployed) + prospec-quickstart template (paired with the CLI quickstart in project-setup US-010) | US-431; REQ-TYPES-030, REQ-AGNT-023, REQ-TEMPLATES-108, REQ-TESTS-029 (ADDED) |
| 2026-06-19 | backfill-promotion-path | prospec-promote-backfill skill registered (SKILL_DEFINITIONS 16) + `scale: backfill` enrolled in the CHANGE_SCALES enum + agent-sync deployment (proposal+delta-spec refs) + README ×2/CLAUDE.md skill list synced | US-432; REQ-TYPES-032/033, REQ-SERVICES-030, REQ-AGNT-024 (ADDED) |
| 2026-06-22 | fix-init-clobber-add-upgrade | prospec-upgrade skill registered/deployed + entry-excluded set {quickstart,upgrade} + agent-sync names missing-trigger skills + quickstart/upgrade fill-missing | US-433/434; REQ-TYPES-035, REQ-TEMPLATES-121, REQ-AGNT-026 (ADDED); REQ-TYPES-030, REQ-TESTS-029, REQ-AGNT-021, REQ-TEMPLATES-108 (MODIFIED) |
| 2026-06-22 | preserve-agent-config-edits | CLAUDE.md/AGENTS.md use `prospec:auto`/`prospec:user` block merging, agent sync/init no longer overwrite hand-written content; lib `mergeManagedDoc` + `hasAutoBlock`/`replaceAutoBlock` + `readFileIfExists`; entry/agents templates gain block markers | US-435; REQ-LIB-021, REQ-AGNT-027, REQ-TEMPLATES-123 (ADDED); REQ-AGNT-008 (MODIFIED) |
| 2026-06-27 | upgrade-config-nudges | canonical agent order unified to `claude, codex, copilot, antigravity` (VALID_AGENTS / AGENT_CONFIGS / AGENT_DIRS) | REQ-AGNT-028 (ADDED) |
| 2026-07-02 | fix-upgrade-doc-coverage | prospec-upgrade skill Step 2 changed to inventory-driven (consumes the report docs inventory as the sole scan scope, per-file consent to update/create, version-mismatch fallback; roots out hardcoded-list drift, issue #48) | REQ-TEMPLATES-121 (MODIFIED) |
| 2026-07-05 | agent-sync-hygiene | skill description single source (skill.ts→frontmatter, registry does not drift) + agent-sync orphan sweep (prospec-* reserved, removedSkills reported) + trigger-word anti-collision (baseline + Chinese, 0 cross-skill substring/dup) (issue #59) | US-411; REQ-AGNT-031/032/033, REQ-TESTS-046 (ADDED) |
| 2026-07-05 | skill-template-partials | skill template boilerplate (Next-Step Handoff/Output-Contract-note) extracted into a Handlebars partials single source (PB-006) + SKILL.md generated marker; re-render is byte-identical (marker excepted); byte-sync contract guard (issue #60) | US-401; REQ-TEMPLATES-143/144, REQ-TESTS-047 (ADDED) |
| 2026-07-06 | slim-skill-trigger-context | L0 registry slimmed per-agent (claude slim / AGENTS.md full, `AgentConfig.surfacesSkillFrontmatter` single source) + ff/plan/archive format refs → per-phase on-demand + knowledge-generate drops the inlined conventions mirror (issue #62) | US-438; REQ-TYPES-059, REQ-AGNT-034, REQ-TEMPLATES-146/147/148 (ADDED); REQ-AGNT-020 (MODIFIED) |
| 2026-07-06 | inject-resolved-knowledge-budgets | ADDED REQ-AGNT-035 (agent-sync injects the resolved token budget, knowledge-loading templates render it via variables, drops the `DEFAULT_KNOWLEDGE_TOKEN_BUDGET` symbol, points at `.prospec.yaml` + `prospec check knowledge-size`), REQ-TESTS-049 (generated skill budget rendering contract, mutation-verified) | US-401; REQ-AGNT-035, REQ-TESTS-049 (ADDED) |
| 2026-07-12 | emit-trigger-scaffold | `prospec agent triggers` fill-missing scaffold (baseline single source `computeUnlocalizedSkills`); the agent-sync hint and quickstart/upgrade onboarding point at this command | US-439 (ADDED); REQ-AGNT-036, REQ-SERVICES-066, REQ-TESTS-052 (ADDED); REQ-AGNT-021, REQ-TEMPLATES-108, REQ-TEMPLATES-121 (MODIFIED) |
| 2026-07-12 | converge-skill-triggers | 8 skill trigger baselines converged to prospec-specific/collision-free/≥3 (removed bare generic terms, added plan's 3rd word) + .prospec.yaml Chinese mirror; ≥3 intent machine-enforced | US-411; REQ-TESTS-053 (ADDED); REQ-AGNT-033 (MODIFIED) |
| 2026-07-17 | translate-feature-specs-to-english | Translated spec to English (Language Policy); no requirement changes. | — |
| 2026-07-25 | align-language-policy-scope | Entry config renders the shared LanguageScope (both render sites); prospec-upgrade gains the consent-gated seeded-wording migration; the language-policy partial goes path-scoped | US-440 (ADDED); REQ-TEMPLATES-151/152 (ADDED); REQ-AGNT-020, REQ-TEMPLATES-121, REQ-SKILL-012 (MODIFIED) |
| 2026-07-29 | add-status-router | Session Start routes as code: the entry config points at read-only `prospec status` (net L0 reduction, CLI-unavailable fallback); both status-lifecycle copies carry the executable-copy pointer; the prose derivation's REQ-TEMPLATES-099 is MODIFIED in sdd-workflow (issue #97) | US-441; REQ-TEMPLATES-158 (ADDED) |
| 2026-07-30 | add-harness-capability-flags | Harness capabilities become declarative per-agent registry flags (`canSpawnSubagent`/`canWorktree`/`canBackground`) injected into the skill render context, with shared-output groups resolved to the conservative intersection; `_harness-capabilities.hbs` becomes the single source for degradation wording (issue #95) | US-443; REQ-TYPES-071, REQ-AGNT-038, REQ-TEMPLATES-167, REQ-TESTS-063 (ADDED) |
