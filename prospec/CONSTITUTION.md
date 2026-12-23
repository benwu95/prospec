# Project Constitution: prospec

> This document defines the guiding principles and constraints for the **prospec** project.
> AI Agents and developers must consult this document before making architectural or design decisions.
>
> Each principle carries an RFC-2119 severity (**MUST** / **SHOULD** / **MAY**) that `/prospec-verify` grades against: violating a MUST → FAIL, SHOULD → WARN; a MAY is advisory (informational, does not affect the grade).

## Principles

### [MUST] Language Policy

**Description**: Change artifacts and their archived summaries — `.prospec/changes/**`, `.prospec/archive/**`, `.prospec/abandoned/**`, `prospec/specs/_archived-history/**` — are written in Traditional Chinese (Taiwan). The trust zone — `prospec/CONSTITUTION.md`, `prospec/README.md`, `prospec/index.md`, `prospec/specs/product.md`, `prospec/specs/features/**`, `prospec/ai-knowledge/**` — always remains in English, as do code, identifiers, technical terms, and git commit messages: it is technical reference read next to the code and cited in English, and is **explicitly NOT** subject to the Traditional Chinese (Taiwan) requirement. Named exceptions inside the trust zone, which MAY use Traditional Chinese (Taiwan):

- keyword data — the `aliases` in `prospec/ai-knowledge/module-map.yaml` and the Aliases column of `prospec/index.md` (native-language terms widen L1 keyword matching)
- the `description` column of `prospec/ai-knowledge/_lessons-ledger.md` (each lesson — and its promotion provenance suffix — is quoted in the language of the original correction; every other column stays English)
- correction evidence recorded in the original language in `prospec/ai-knowledge/_playbook.md` (its `Re-evidence` bullets)
- `prospec/ai-knowledge/_glossary.md` as a whole (user-managed — the project owner picks its language)

Named exceptions inside the change-artifact zone, which stay **English** because their content is copied into the trust zone verbatim:

- the `**Spec:**` block of `.prospec/changes/**/delta-spec.md` — it lands verbatim as the REQ body in `prospec/specs/features/**`, so it is authored in THAT zone's language; the surrounding Before/After/Reason narrative stays in Traditional Chinese (Taiwan)

**Rationale**: The project owner reviews their own change narrative in Traditional Chinese (Taiwan), reducing communication barriers; archive summaries are that narrative's committed copy, so they follow it rather than the English Feature Specs. The trust zone sits next to the code as technical reference (and is what reviewers cite in English), so keeping it — like code, terminology, and commit history — in English follows industry convention and matches its actual, review-endorsed state. This rule and the entry config are generated from one resolved path set (`lib/language-policy.ts`), so the two cannot drift into contradicting each other.

**Verify**: stations: all; check: language-policy-drift; covers: Description matches generated text for configured language scope. Files under `.prospec/changes/**`, `.prospec/archive/**`, `.prospec/abandoned/**`, and `prospec/specs/_archived-history/**` are written in Traditional Chinese (Taiwan); `prospec/CONSTITUTION.md`, `prospec/README.md`, `prospec/index.md`, `prospec/specs/product.md`, `prospec/specs/features/**`, `prospec/ai-knowledge/**`, code, technical terms, and commit messages are in English. The named exceptions above are NOT violations — in either direction — and an audit does NOT flag the English trust zone as a Language-Policy violation (the zone is exempt).

---
### [MUST] Atomic Commits and Format Requirements

**Description**: Each independent functional unit is committed on completion. A commit contains exactly one feature, fix, or refactor — never unrelated changes mixed together. Standard change delivery follows a two-stage commit lifecycle (the feature commit upon reaching `/prospec-verify` grade S/A folding implementation, review/verify fixes, module READMEs, and factual counts; followed by the archive commit after `/prospec-archive`). Furthermore, every commit message MUST adhere to the Conventional Commits specification and repository conventions:
- **Header format**: `<type>(<scope>): <description>` or `<type>: <description>`.
- **Allowed types**: `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`, `perf:`, `ci:`.
- **Scope**: Optional but encouraged; specifies the touched module or subsystem in lowercase (e.g., `feat(measure):`, `docs(specs):`, `fix(cli):`).
- **Subject line**: Written in English, imperative mood, concise, lowercase, with no trailing period.
- **Breaking changes**: Indicated by `!` before `:` (e.g., `feat(api)!: ...`) or `BREAKING CHANGE: <description>` in the footer.
- **Body**: Separated from header by a blank line; MUST be formatted as a bulleted list (`- ...`); prose paragraphs are prohibited; written entirely in English explaining "what" and "why".
- **Footers & Attribution**: Standard footer tokens (e.g., issue references `Closes #NN`); AI co-authorship attribution (e.g., `Co-authored-by:`) is strictly prohibited.

**Rationale**: Atomic commits keep version history clean, bisectable, and traceable. Adhering strictly to Conventional Commits with bulleted bodies ensures uniform automated changelogs, prevents prose clutter in `git log`, and keeps commit metadata focused purely on technical changes.

**Verify**: stations: verify; Each commit holds one concern; follows Conventional Commits syntax (`<type>(<scope>): <description>`); uses allowed types (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `perf`, `ci`); messages are entirely in English; bodies are bulleted lists; footers follow conventional tokens; no AI co-authorship attribution.

---
### [MUST] User Stories Follow INVEST

**Description**: Every User Story (`proposal.md`) satisfies the INVEST criteria:

| Criterion | Description |
|-----------|-------------|
| **I**ndependent | Self-contained, deliverable independently |
| **N**egotiable | Not a rigid contract — leaves room for discussion |
| **V**aluable | Delivers clear value to users or stakeholders |
| **E**stimable | Effort can be estimated — requirements are sufficiently clear |
| **S**mall | Completable within a single iteration |
| **T**estable | Has explicit, verifiable acceptance criteria |

**Rationale**: INVEST ensures requirement quality. Stories that violate it tend to cause scope creep, inaccurate estimates, and delivery delays.

**Verify**: stations: story; `/prospec-verify`'s full audit checks each User Story against the six criteria and grades a violation by severity (this rule is `[MUST]` → FAIL). `/prospec-new-story` runs the same check as an **advisory** nudge — concerns are recorded to `quality_log` but do not hard-block the Story (a per-criterion gate at new-story historically blocked nothing). Non-compliant stories should be rewritten or split; authoritative enforcement is this audit, not the new-story station.

---
### [MUST] Test-Driven Development

**Description**: Code follows the TDD workflow — **RED** (write a failing test) → **GREEN** (minimum code to pass) → **REFACTOR** (improve while green). Every public function ships with tests.

**Rationale**: TDD ensures code quality, reduces regression risk, and drives modular design. Writing tests first also validates requirement understanding.

**Verify**: stations: tasks; check: test-provenance; covers: Test suite execution, freshness, and exit code. Every new feature or bug fix ships with corresponding tests; coverage is ≥ 80%; `test:` commits precede or accompany `feat:` commits.

---
### [SHOULD] One-way Dependency Direction

**Description**: Modules import in one direction only: `cli → services → lib → types`. No upward imports, no circular imports.

**Rationale**: A clean, acyclic dependency graph keeps layers independently testable and prevents business logic leaking into the I/O layer.

**Verify**: stations: plan, review; check: import-direction; covers: Layer import hierarchy and DAG acyclicity. Lower layers (`types`, `lib`) do not import higher layers (`services`, `cli`); the module dependency graph is a DAG.

---
### [SHOULD] User-Facing Documentation Stays Current

**Description**: When a change adds, changes, or removes a user-facing surface documented in the public documentation — the root READMEs and the Markdown pages under `docs/` (a feature, command, skill, workflow, or directory layout) — that documentation is updated in the same change, during implementation — before verification. The public documentation is **bilingual**: each root README and each Markdown page under `docs/` has an English file and a Traditional Chinese `.zh-TW.md` twin, and each pair stays at content parity — a user-visible edit to either lands in the other within the same change. Pure internal changes (refactors, tests, or docs outside the public documentation) that touch no documented surface are exempt.

**Rationale**: For a developer tool, stale public documentation silently misleads every user — the cost lands on people outside the change. Folding the documentation update into implementation keeps "done" honest: cheap alongside the code, expensive when discovered later.

**Verify**: stations: verify; `/prospec-verify`'s Constitution audit checks whether a change that altered a documented surface also updated **both** languages of every affected page — the root READMEs and the `docs/` Markdown pairs; a gap in either is graded **WARN** (advisory — does not block grade S/A) and recorded to `quality_log`. Prose parity has **no machine guard**: `pnpm counts:check` covers only the anchored factual numbers, and the public-docs contract checks only that each Markdown page under `docs/` has a twin with the same heading structure, so the audit is the sole enforcement point for content parity. Governs the prospec project only; intentionally NOT encoded into any shipped Skill template.

### [MUST] Factual Count Integrity

**Description**: Factual counts — test tallies, template/skill/reference inventories, module file counts, feature spec `story_count`/`req_count`, and the public `prospec check` enumeration (in the CLI reference pair `docs/reference/cli-reference.md` and `docs/reference/cli-reference.zh-TW.md`) — are duplicated across `README.md`, `README.zh-TW.md`, `CONTRIBUTING.md`, `docs/reference/cli-reference.md`, `docs/reference/cli-reference.zh-TW.md`, `prospec/index.md`, module READMEs, and feature spec frontmatter. Three tiers govern them:

1. **Machine-owned** (`pnpm counts`): `scripts/sync-counts.ts` regenerates test counts and `.hbs`/skill/reference inventories from source. Run `pnpm counts` to sync; never hand-edit these numbers.
2. **CI-gated** (`pnpm counts:check`): the checker runs in `ci.yml` and exits non-zero on drift. A failing `counts:check` blocks merge.
3. **Hand-maintained** (everything else): module README `(N files, N lines)` headers, feature spec frontmatter `story_count`/`req_count`, and the `prospec check` prose enumeration in both CLI Reference files have no single source. That enumeration names a SUBSET of `DRIFT_CHECK_IDS` by id, with the rest described in prose, and its one machine guard proves only that every id it does name is real — a check the enumeration omits stays invisible to it. When a change adds or removes a module source file, graduates or deprecates a REQ, or appends a `DRIFT_CHECK_IDS` entry, re-derive these from the filesystem or the spec body at the same sync point and land them in the **same feature commit**. Never copy a sibling doc or carry a declared value forward by arithmetic — that propagates any pre-existing offset.

The drift engine does **not** check count accuracy — a correct aggregate can mask offsetting per-layer errors.

**Rationale**: Factual counts drift silently and compound: 23 occurrences over 6 modules before machine ownership was established (PB-004 provenance), and every new drift check missed the README prose enumeration until adversarial review caught it (PB-009 provenance, 5 occurrences across 3 modules). Splitting counts into three explicit tiers eliminates the assumption that `pnpm counts` covers everything — it does not.

**Verify**: stations: verify; check: spec-counters; covers: Feature spec frontmatter counter alignment. `pnpm counts:check` passes in CI for machine-owned counts. Hand-maintained counts are audited by `prospec-verify`'s Constitution check. Every check id **annotated with its severity** in either CLI Reference file is a real `DRIFT_CHECK_IDS` member, and both files name the same real ids (both contract-guarded). An id mentioned without a severity, and whether the enumeration still COVERS a newly added check, are audited by `prospec-verify`'s Constitution check — not by a machine.

---
### [MUST] Pre-Merge CI Checks

**Description**: All changes MUST pass the same suite of checks enforced by GitHub Actions CI before merging. This includes:
1. **Linting**: `pnpm run lint`
2. **Type Checking**: `pnpm run typecheck`
3. **Tests & Coverage**: `pnpm run test:coverage` (with ≥ 80% coverage)
4. **Factual Counts**: `pnpm run counts:check`
5. **Agent Templates**: `pnpm run agents:check`
6. **Knowledge Sync**: `pnpm run knowledge:check`
7. **Release-Owned Versions**: `pnpm run versions:check` — compares the package version and `MINIMUM_CLI_VERSION` with the merge-base; the release commit that changes them is pushed to `main` directly, so the release checklist does not run it
8. **Project Drift**: `prospec check --strict`

**Rationale**: Running these checks locally or verifying them in CI prevents broken code or drifted documentation from entering the `main` branch. It ensures that all project invariants (types, linting, tests, counts, agent configurations, and knowledge health) remain strictly enforced.

**Verify**: stations: verify; The CI workflow passes successfully on the pull request. For local verification, all of the listed `pnpm` and `prospec` commands exit with code 0.

---

<!-- Add your own principles below. Tag each with [MUST] / [SHOULD] / [MAY] so verify can grade them. -->

## Constraints

- [x] Change artifacts (`.prospec/changes/`, `.prospec/archive/`, `.prospec/abandoned/`, `specs/_archived-history/`) are written in Traditional Chinese (Taiwan); the trust zone stays English (exempt, minus the named exceptions)
- [x] Commits are atomic by feature; follow Conventional Commits; messages in English; bodies are bulleted lists; no AI co-authorship
- [x] All changes MUST pass CI parity checks (`lint`, `typecheck`, `test:coverage`, `counts:check`, `agents:check`, `knowledge:check`, `versions:check`, `prospec check --strict`) before merge
- [x] User Stories satisfy INVEST — advisory (non-blocking) nudge at `/prospec-new-story`, authoritatively enforced by `/prospec-verify`'s audit
- [x] No feature commits without tests (tests precede or accompany implementation); coverage ≥ 80%
- [x] Dependency direction is `cli → services → lib → types` — no reverse or circular imports
- [x] User-facing changes update the public documentation in **both** languages — the root READMEs and the Markdown pages under `docs/` — in the same change ([SHOULD] — verify Constitution audit WARNs on a gap)
- [x] Factual counts: machine-owned via `pnpm counts` (never hand-edit); CI-gated via `pnpm counts:check`; hand-maintained counts re-derived from source at sync point (same feature commit)

---

## Quality Standards

- **Testing**: All public functions have unit tests; coverage ≥ 80%
- **Documentation**: Change artifacts and their archived summaries in Traditional Chinese (Taiwan); code, commit messages, and the trust zone (AI Knowledge base, `specs/features/`, `index.md`, `CONSTITUTION.md`) in English; the bilingual public documentation (root READMEs and Markdown pages under `docs/`) kept current and at parity with user-facing changes ([SHOULD] — verify WARNs on a gap)
- **Commits**: Conventional Commits; atomic by feature; messages in English; bodies as bulleted lists (no prose paragraphs); no AI co-authorship attribution
- **Pre-Merge Checks**: Code MUST pass `lint`, `typecheck`, `test:coverage`, `counts:check`, `agents:check`, `knowledge:check`, `versions:check`, and `prospec check --strict`
- **Requirements**: User Stories satisfy INVEST with explicit acceptance criteria
- **Counts**: `pnpm counts` for machine-owned tallies; `pnpm counts:check` in CI; hand-maintained counts (module file counts, spec frontmatter, CLI reference check enumeration) re-derived from source at each sync point

---

> Last updated: 2026-08-06
