# Prospec CLI Reference
[繁體中文](./cli-reference.zh-TW.md) • [Documentation](../README.md)

> The command, layout and architecture detail for
> [prospec](../../README.md). The README and the [docs pages](../README.md) keep the onboarding and guides;
> this file keeps the reference tables.

## Contents

- [Generated project layout](#generated-project-layout)
- [CLI Commands](#cli-commands)
- [Configuration](#configuration)
- [Architecture](#architecture)

---

## Generated project layout

```
your-project/
├── .prospec.yaml              # Prospec config
├── CLAUDE.md                  # Claude Code config (Layer 0, <100 lines)
├── AGENTS.md                  # Antigravity / Codex / Copilot config (agents.md standard)
├── {base_dir}/
│   ├── README.md              # Short Prospec intro for this project's readers
│   ├── CONSTITUTION.md        # Project rules (user-defined)
│   ├── index.md               # AI Entry Point & Module index (Markdown table)
│   ├── specs/
│   │   ├── product.md         # Product Spec (PRD entry point)
│   │   └── features/          # Living Feature Specs (accumulated)
│   └── ai-knowledge/
│       ├── _conventions.md    # Project conventions
│       ├── _playbook.md       # Team lessons promoted by prospec-learn (human-gated)
│       ├── _lessons-ledger.md # Accumulating lessons ledger, auto-fed at Archive (version-controlled)
│       ├── raw-scan.md        # Auto-generated project scan data
│       ├── module-map.yaml    # Module dependencies
│       ├── feature-map.yaml   # Feature→module index (optional; bootstrapped at Archive)
│       └── modules/
│           └── {module}/
│               └── README.md  # Module-specific docs
├── .prospec/                  # Change management (not committed)
│   ├── changes/
│   │   └── {change-name}/
│   │       ├── proposal.md        # User Story + acceptance criteria
│   │       ├── plan.md            # Implementation plan
│   │       ├── tasks.md           # Task breakdown (checkbox format)
│   │       ├── delta-spec.md      # Patch Spec (ADDED/MODIFIED/REMOVED)
│   │       └── metadata.yaml      # Change lifecycle metadata
│   └── archive/               # Archived completed changes
├── .claude/skills/            # Skills for Claude Code (one dir per skill)
│   ├── prospec-explore/
│   ├── prospec-new-story/
│   ├── prospec-plan/
│   ├── prospec-tasks/
│   ├── prospec-ff/
│   ├── prospec-implement/
│   ├── prospec-review/
│   ├── prospec-verify/
│   ├── prospec-archive/
│   ├── prospec-learn/
│   ├── prospec-knowledge-generate/
│   ├── prospec-knowledge-update/
│   ├── prospec-backfill-spec/
│   ├── prospec-promote-backfill/
│   ├── prospec-quickstart/       # one-time onboarding finisher (on disk, excluded from entry config)
│   └── prospec-upgrade/          # version-upgrade finisher (on disk, excluded from entry config)
└── .agents/skills/            # Same skills, agents.md format (Antigravity / Codex / Copilot)
    └── prospec-*/
```

---

## CLI Commands

Every command except `--version`, `--help`, `help`, `print-template` and `config` requires git and a project directory (the `--cwd` target when given) inside a git work tree; elsewhere it exits 1 before acting and names the remedy (see [Upgrading](../guides/upgrading.md)).

The shared error format shows an error code, a description and a suggested fix on stderr; the command exits with a nonzero status. Commands that support `--json` keep their existing JSON formats and error handling. Unknown configuration fields produce warnings on stderr, even with `--quiet`, but do not stop the command by themselves. With `--json`, these extra warning messages are omitted. See the [Configuration Reference](./configuration.md) for which fields are checked and how unknown fields are handled.

### Infrastructure Commands

| Command | Description |
|---------|-------------|
| `prospec quickstart [options]` | One-command onboarding: runs `init` + `agent sync`, then hands off to `prospec-quickstart` |
| `prospec upgrade [--cwd <dir>]` | After a version bump: record version in `.prospec.yaml`, re-run `agent sync`, and create missing init docs |
| `prospec init [options]` | Initialize Prospec project structure (sets language and agents) |
| `prospec knowledge init [options]` | Static project scan to generate `raw-scan.md` and module boundary skeletons |
| `prospec knowledge update [options]` | Mechanical incremental knowledge sync from `delta-spec.md` into `module-map` and `index.md` |
| `prospec knowledge verify <modules>` | Stamp `last_verified` and `source_digest` for named modules in `module-map.yaml` for staleness checks |
| `prospec agent sync [--cli <name>]` | Sync AI agent configs and generate Skills across configured harnesses |
| `prospec agent triggers [--write <file>]` | Print ready-to-translate `skill_triggers` + `skill_exclusions` scaffold and optionally write back |
| `prospec config example` | Print complete annotated `.prospec.yaml` reference with example values |
| `prospec print-template <path>` | Print raw content of bundled template (offline, node-free) |

#### Infrastructure Commands Breakdown

- **`prospec quickstart [options]`**
  - **Purpose**: Fast, streamlined onboarding by chaining `init` and `agent sync`.
  - **Behavior**: Run it inside a git repository. For a new project, run `git init` first and stage source files with `git add` before Knowledge generation. If `.prospec.yaml` already exists, Quickstart skips `init` and reruns `agent sync`. It then prompts you to run `prospec-quickstart` in your AI agent for trigger localization and Knowledge generation.
  - **Options**: Accepts the same `--name`, `--agents`, `--language`, and `--trust-zone-language` options as `init`.

- **`prospec upgrade [--cwd <dir>]`**
  - **Purpose**: Deterministic project and template upgrade following a Prospec version bump.
  - **Behavior**:
    - Stops before writing anything when `knowledge.base_path` names a directory other than `{paths.base_dir}/ai-knowledge`, printing the migration steps: move the Knowledge files into `{paths.base_dir}/ai-knowledge` (merge when it already exists; skip when the two are the same directory or the old path no longer exists), delete the field, and run `prospec upgrade` again. A value equal to `{paths.base_dir}/ai-knowledge` is accepted and reported for deletion.
    - Updates the `version` field in `.prospec.yaml` (merged in place, preserving comments and formatting).
    - Re-runs `agent sync` to align agent configurations and Skill templates with the latest release.
    - Scaffolds any missing init-created files from templates (`skip-if-exists`, never overwriting or reordering existing files).
    - Prints a migration report with a docs inventory, handing off to `prospec-upgrade` for consent-gated format migrations.
    - Marks each inventory line `[canonical]` (a whole-file canonical document) or `[canonical] [preserves-user-content]` (a canonical format wrapped around an authored user block — `_module-readme-conventions.md` and its Project Section Extensions registry, for instance). A `[preserves-user-content]` document is never replaced whole-file: a consented migration refreshes only its generated format and keeps your registered sections byte-for-byte, and a marker-less legacy document goes through a no-clobber migration diff — reported as blocked, and left unchanged, if that diff cannot preserve your block.

- **`prospec init [options]`**
  - **Purpose**: Initialize Prospec project structure and baseline configuration.
  - **Behavior**: Creates the project skeleton and an initial `AGENTS.md`. Next, run `prospec agent sync` to generate instructions and Skills for the selected agents: `CLAUDE.md` and `.claude/skills/` for Claude Code; `AGENTS.md` and `.agents/skills/` for Codex, GitHub Copilot and Antigravity. `prospec quickstart` runs both commands in order. `init` also maintains the `.gitignore` managed block (see [The `.gitignore` managed block](#the-gitignore-managed-block)).
  - **Output**: By default, shows the result summary and next steps. `--verbose` also lists completed steps and each file's result: `created` for a new file, `skipped` for an existing file kept as-is, or `merged` for a file processed by the merge operation. A `merged` file may have identical content afterward. `--quiet` writes nothing to stdout; warnings still appear on stderr. These output details apply to `init`; other commands have their own verbose output.
  - **Options**: `--language <lang>` (sets the change-artifact language, default English), `--trust-zone-language <lang>` (sets the trust-zone language and skips its prompt; interactive init asks only when the artifact language is non-English, defaulting to it; CI mode without the flag stays English), `--name <name>`, `--agents <list>`.

- **`prospec knowledge init [--depth <n>] [--dry-run] [--raw-scan-only]`**
  - **Purpose**: Statically scan project source code to generate structure snapshots and module skeletons.
  - **Behavior**:
    - Scans the repository to generate `raw-scan.md` and initial curated skeletons (`module-map.yaml`, `prospec/index.md`, `_conventions.md`, only if absent).
    - Lists git index members: run `git add` for new files first. Untracked and ignored files outside the index are not scanned; tracked build/dependency files, dot-directory files and deep files can appear, subject to sensitive-file and configured `exclude` rules. Symlinks are not followed and submodule gitlinks are not expanded.
    - `--depth <n>`: Directory Tree depth (default `10`); does not limit file listing or module detection. An unavailable file source fails raw-scan generation without writing its output.
    - `--raw-scan-only`: Regenerates **only** `raw-scan.md` (deterministic, zero LLM, leaving curated files untouched) to refresh snapshots before `prospec-knowledge-generate`.

- **`prospec knowledge update [--change <name>] [--module <m>...]`**
  - **Purpose**: Incrementally sync knowledge boundaries from a change's `delta-spec.md` or named modules.
  - **Behavior**:
    - Regenerates the `prospec/index.md` auto block from `module-map.yaml`.
    - Backfills curated fields from the old index only when absent in the map. Explicit empty arrays or strings stay authoritative and render as `—`.
    - Preserves authored content outside the index auto block and adds the canonical Loading Strategy only when absent; an existing authored strategy is retained. The strategy is recognized by its untranslated `Progressive Knowledge Loading Strategy` h2 heading (ATX or setext, a trailing HTML comment allowed); headings inside fenced examples or HTML comments do not count as an existing section, and their original content is preserved. An existing marker-less index keeps its content and gains a managed auto block; only whole marker lines outside fenced code delimit that block, so a marker quoted inline or in an example never captures authored text.
    - Module-map changes preserve surviving node comments, scalar style (including folded scalars), flow/block collection style and unrelated values declared by the Prospec schema. Changed writes refuse undeclared fields or invalid value types with a diagnostic naming the map and the first offending field path, and leave the map unchanged; delta-mode `knowledge update` makes that judgment before writing any README; arbitrary metadata extensions and older-version writes of newer data are not supported. If curated migration fails, the existing index is also retained and regeneration is skipped with a warning. No-op paths keep the original bytes. Actual writes may normalize whitespace and wrapping, and aliases within supported data may be materialized to preserve values when their anchor owner changes or is removed.
    - Creates skeleton READMEs for genuinely new modules; a REMOVED requirement lists its module as README-pending and never deprecates or unregisters it from `module-map.yaml`.
    - Skeleton Key Files use git index members with sensitive-file and configured exclusions. If no index members exist, add new files with `git add`, delete the skeleton and re-run. A listing failure leaves Key Files empty and reports the cause; delete the skeleton and re-run after fixing it. Refused module paths produce a separate warning pointing to `unsupported-module-path`.
    - With `--change`, refuses before classifying or writing anything when `module-map.yaml` exists but cannot be read, parsed or validated, or resolves outside the knowledge root — naming that cause instead of reporting every REQ as not a module.
    - Never rewrites existing README content (preserving authored knowledge) and reports a `README content pending` worklist.

- **`prospec knowledge verify <module>...`**
  - **Purpose**: Stamp the `last_verified` timestamp and the `source_digest` of each named module in `module-map.yaml`.
  - **Preparation**: Use `git add` for intended new source files first. Membership follows the index and contents follow the working tree, so edits and deletions of existing tracked files need no staging; untracked scratch files do not participate in freshness.
  - **Behavior**: Records when module knowledge was confirmed current and the digest of the source it was confirmed against; `prospec check` compares that digest with the current source to detect stale documentation. A module whose stamp is already later than its value at `HEAD` and whose source digest is unchanged is skipped and printed as `skipped`; when every named module is skipped, `module-map.yaml` is not rewritten. A module whose digest cannot be computed refuses the whole write.

- **`prospec agent sync [--cli <name>]`**
  - **Purpose**: Synchronize AI agent configurations and generate Skills.
  - **Behavior**:
    - Writes `CLAUDE.md` and `.claude/skills/` for Claude Code.
    - Writes shared `AGENTS.md` and `.agents/skills/` for Antigravity, Codex, and GitHub Copilot.
    - Injects localized trigger words from `.prospec.yaml` `skill_triggers`.
    - Only refreshes `prospec:auto` sections in entry configs, preserving whatever is written in `prospec:user`.
    - Maintains the `.gitignore` managed block for every configured agent; `--cli` leaves `.gitignore` untouched.

- **`prospec agent triggers [--write <file>]`**
  - **Purpose**: Generate a ready-to-translate localization scaffold with two blocks — `skill_triggers` (invocation words) and `skill_exclusions` (short phrases naming what a skill is NOT for; rendered as a `Not for:` clause after the description) — listing only the skills still missing an entry in each; `--write` inserts the missing keys of both maps in one validated write.
  - **Behavior**:
    - Lists unlocalized skills with their English baselines (from `SKILL_DEFINITIONS`).
    - `--write <file>`: Safely inserts only missing keys back into `.prospec.yaml` without overwriting existing entries.

- **`prospec config example`**
  - **Purpose**: Output a fully annotated `.prospec.yaml` reference with comments and example values.

- **`prospec print-template <path>`**
  - **Purpose**: Output raw bundled template contents without requiring Node.js runtime execution.

#### Agent Configuration Layout & Safety

`prospec agent sync` writes entry configs and Skills for each enabled agent:
- **Claude Code** → `CLAUDE.md` + `.claude/skills/`
- **Antigravity / Codex / GitHub Copilot** → `AGENTS.md` + `.agents/skills/` (shared [agents.md](https://agents.md) open standard; written once when multiple agents are enabled)

Skills whose workflow depends on the harness — `prospec-review`, `prospec-verify`, `prospec-plan`, `prospec-tasks`, and `prospec-ff` — state what it can do (`can_spawn_subagent` / `can_worktree` / `can_background`) directly instead of asking the agent to guess at runtime. Because one `.agents/skills/` copy serves several agents, it declares the **intersection** of their capabilities — never promising what one cannot do. Their shared `delegation-protocol.md` reference is the one exception to branching: it reads the same on every host, because the delegation ticket, the snapshot and the checkpoint come from the prospec CLI and git, not from a host capability.

> [!NOTE]
> **Editing Safety**: Entry configs carry `prospec:auto` and `prospec:user` blocks. `agent sync` (and `init` on `AGENTS.md`) only refreshes the `auto` block and preserves whatever you write in the `user` block; existing hand-written `CLAUDE.md` / `AGENTS.md` files are migrated into the `user` block on first sync rather than overwritten.

#### The `.gitignore` managed block

`init` and a full `agent sync` (which `quickstart` and `upgrade` also run) keep one block between `# prospec:auto-start` and `# prospec:auto-end` in the project's `.gitignore`, and print whether they created or updated the file:

- It ignores prospec's local working files: `.prospec/*` and `prospec-report.json`.
- It re-includes the `prospec-*` skill directories, the subdirectories the sync writes into them, and the files there with the extensions the sync writes. Its lines depend only on the configured agents and the files the sync writes, not on your rules, so every teammate's sync writes the same block.
- Treat the `prospec-*` directories as managed by prospec: the block's rules apply to every file in them, so a file you add there can end up tracked or ignored by them.
- Content outside the block is kept. The block is appended on first write and then updated in place, so rules you add after it take precedence — for example `!/.prospec/changes/` to version your change artifacts.
- After writing, inside a git repository, the command checks the existing skill files with `git check-ignore` and prints one warning per rule that still ignores any of them, naming the rule's file, line and pattern — for example `.claude/` before the block: git does not look inside an excluded directory, so the block cannot re-include the skills below it.
- When that rule is in the project's own `.gitignore`, the command also prints lines to add **at the end** of `.gitignore`; it never writes them. They re-include each excluded directory on the way and re-exclude the rest of its contents, then re-include the skill files. They name the skill directories as `prospec-*`, so they also cover `prospec-*` directories the rule did not exclude, where files with other extensions can become ignored. For a rule anywhere else — a personal exclude (`.git/info/exclude`, the global excludes file), a parent directory's or a nested `.gitignore` — the warning names the rule for you to change.
- `agent sync --cli <name>` leaves `.gitignore` untouched.

#### Project-scan language support

`prospec knowledge init` (incl. `--raw-scan-only`) detects the following into `raw-scan.md`. Detection is deterministic (no LLM, no network) and best-effort; coverage differs by section:

| Language | Tech Stack | Dependencies | Entry Points | Config Files |
|----------|:---:|:---:|:---:|:---:|
| JavaScript / TypeScript | ✅ (+ framework) | ✅ `package.json` | ✅ | ✅ |
| Python | ✅ | ✅ `pyproject.toml` / `requirements.txt` | ✅ | ✅ |
| Go | ✅ | ✅ `go.mod` | ✅ | ✅ |
| Rust | ✅ | ✅ `Cargo.toml` | ✅ | ✅ |
| Java / Kotlin | ✅ Maven / Gradle | ✅ `pom.xml` ¹ | ✅ | ✅ |
| C# | ✅ | ✅ `*.csproj` | ✅ | ✅ |
| Ruby | ✅ | — ² | ✅ | ✅ |
| PHP | ✅ | ✅ `composer.json` | — | ✅ |
| C | ✅ ³ | ✅ `vcpkg.json` / `conanfile.txt` ⁴ | ✅ | ✅ |
| C++ | ✅ ³ | ✅ `vcpkg.json` / `conanfile.txt` ⁴ | ✅ | ✅ |
| Swift | ✅ `Package.swift` | — ⁵ | ✅ | ✅ |

¹ Java dependencies are read from Maven `pom.xml` only — the Gradle Groovy/Kotlin DSL is not statically parsed. ² Ruby dependencies are not parsed (`Gemfile` is a Ruby DSL). ³ C vs C++ is inferred from source-file extensions; set `tech_stack` in `.prospec.yaml` to override. ⁴ C/C++ dependencies are read from declarative manifests only — `CMakeLists.txt` and `conanfile.py` are imperative and not parsed. ⁵ Swift dependencies are not parsed (`Package.swift` is imperative Swift). Any unrecognized language still appears in the Directory Tree and File Stats sections — and, because an unlisted extension counts as source, its code directories stay OUT of Directories Without Source Files.

**Directories the scan cannot classify as code.** `raw-scan.md` also carries a `Directories Without Source Files` section: each topmost directory in which no file counts as source — the module detector requires a file to carry an extension AND for that extension not to be on its non-source denylist, so a directory whose only content is extensionless files (a `bin/` of scripts) lands here too. Root-level files belong to no directory and are never listed. It is a scan fact, not a detection verdict: a curated `module-map.yaml` (which detection always prefers) or the no-module fallback can still make such a directory a module. The section is the evidence `prospec-knowledge-generate` weighs when deciding whether one of them — a `manifests/` of Kubernetes YAML, a `chapters/` of LaTeX — is really this project's substance and belongs in `module-map.yaml`.

**A language outside this table?** It still scans — the Directory Tree and File Stats sections are always populated, and `prospec-knowledge-generate` reads the source directly. The Tech Stack line falls back to `unknown`; declare it authoritatively in `.prospec.yaml` `tech_stack` (free-form — it overrides auto-detection and is reported with `Source: config`):

```yaml
tech_stack:
  language: zig
  package_manager: zig build
```

Entry Points, Dependencies, and Config Files have no per-language override — they stay empty for an unrecognized language until detection patterns are added (the scan never invents them).

### Change Management Commands

#### Lifecycle & Scaffolding Commands

| Command | Description |
|---------|-------------|
| `prospec status [--json]` | Read-only check of in-flight changes, lifecycle station, next steps, blocking gates, and unresolved `quality_log` WARNs; each `reason:` line carries a stable `[CODE]`. On a clean workspace, reports the drift report's state. Whenever it judges knowledge freshness — on a clean workspace, and for an in-flight change awaiting review or archive — computing module source digests records the work tree into temporary index copies outside the project, and git runs the project's clean filters and `hook.<name>` hooks while doing so. `--json` emits the full report to stdout |
| `prospec change story <name> [options]` | Create a scaffold with `--related-module <m>...` or `--no-related-modules`, or freeze/amend acceptance scenario baselines (`--freeze-scenarios`, `--amend-scenarios`) |
| `prospec change plan [--change <name>] [--force]` | Create technical implementation plan scaffold (`plan.md` + `delta-spec.md`) |
| `prospec change tasks [--change <name>] [--force]` | Create task checklist scaffold (`tasks.md`) |
| `prospec change auto-draft [options]` | Scaffold fix changes from drift findings (or an explicit `--target`) without hand-copying the report |
| `prospec spec show <feature> [options]` | Read-only targeted REQ or Story slice from Feature Specs for token efficiency |
| `prospec constitution show --station <s> \| --rule <name>` | Read-only Constitution slice for one station (from the rules' `stations:` declarations), or one rule; fails open to the whole file |
| `prospec archive --pending --dry-run` | Preview all verified changes, blockers and the distinct count with stale evidence. |
| `prospec archive <name...> [--dry-run] [--merged <name>=<full-oid>...]` | Archive verified changes: move directory, generate summary, and mechanically sync specs |
| `prospec archive finalize <name> [--bundle <identity>] [--dry-run]` | Post-archive finalization: copy final summary to audit trail, reconcile spec counters and refresh the product Feature Map |
| `prospec history paths [--json]` | Read-only source and canonical history roots |
| `prospec history import --from <project-root> [--dry-run] [--json]` | Copy-import same-project legacy history while retaining sources |

#### State, Tracking & Validation Commands

| Command | Description |
|---------|-------------|
| `prospec change scale <scale> [--change <name>]` | Set complexity scale (`quick` / `standard` / `full` / `backfill`) |
| `prospec change related-modules [module...] [--no-related-modules] [--change <name>]` | Replace the complete `related_modules` declaration with known modules or `--no-related-modules` |
| `prospec change status <to> [--change <name>]` | Forward-only lifecycle transition (refuses backward or invalid transitions) |
| `prospec change progress [options]` | Calculate code-task progress (excluding `[M]` / `[V]`) and flip checkboxes |
| `prospec change direction [options]` | Request a plan direction or record an explicit choice before verification |
| `prospec change log [options]` | Append structured `quality_log` entry in `metadata.yaml`; `--verifier-report <file>` records a validated plan/tasks verifier report (`FLAWS` → `FAIL`) |
| `prospec change delegate [options]` | Ticket a review/verify delegate before it spawns, `--receive` its payload when it returns, or `--spawn-failed` to end it with a WARN; it detects and preserves, never writing the working tree, index, HEAD or refs |
| `prospec review merge --findings <file> [options]` | Merge review JSON findings into cumulative `review.md` table (refused while a review delegation is unsettled) |
| `prospec verify context --change <name>` | Project deterministic verification context (`verify-context.json`) combining baseline, spec, proposal, code snapshot, and test facts |
| `prospec verify record [options]` | Compute S/A/B/C/D grade from machine/judgment dimensions, validate against context and baseline, and advance to `verified` on S or A (refused while a verify delegation is unsettled) |
| `prospec learn upsert --lesson <file> [options]` | Idempotent lesson ledger upsert and evaluate promotion rules |
| `prospec learn playbook --station <s> [--modules <m,…>] \| --modules <m,…> \| --id <PB-NNN>` | Read-only playbook catalog with station-selected bodies, legacy module selection, or one entry by id |
| `prospec learn yield [options]` | Calculate lens yield statistics and retirement recommendations from archived reviews |
| `prospec validate <kind> [target] [options]` | Machine validation of artifact structural integrity (exits 1 on failure) |

#### Change Management Commands Breakdown


##### Escalation and scoped retries

`status --json`, `change log --json`, `review merge --json` and `verify record --json` expose structured outcomes. Command handlers send refusals to stderr with exit status 1. Escalation errors distinguish persisted events from observed events and report partial writes. Check the exit status before parsing output. Argument errors and pre-command checks for project configuration and a Git work tree can return plain text even with `--json`.

The lifetime ledger is `quality_log`; non-default `workflow.max_station_retries` applies to every reader. At ordinal 2 or later, a pending event offers only re-scope, abandon and break-glass, recommending re-scope. Only an explicit composed WARN with a nonempty `Manual override: <reason>` authorizes one new attempt for the current event and station; report warnings and legacy unbound markers do not grant permission. Accepted replay does not consume a grant. Resolution expires unused grants, and a new event cannot reuse one. Tests remain independent.

Re-scope means a developer-approved proposal change or new Story; scenario amendments retain reason/digest/lifecycle gates and cannot regress status or unlock escalation. Abandon means stopping while retaining artifacts and reasons; rollback requires a separate human decision.

Review preserves artifact→metadata ordering; verify preserves metadata→evidence ordering. Receipt-bound repairs never append a second accepted verdict or consume another grant. Persistent-test refusal records the event before rechecking and splicing metrics; failed event writes leave metrics unchanged. Status writes no workflow state, and verify/archive retain durable override reasons, event binding and usage after PASS.

- **`prospec status`**
  - Standalone drafts appear separately in optional `backfillDrafts` with `name` and `action: review-backfill-draft`. They suppress clean and drift output pending human review and slug confirmation.
  - **Purpose**: Read-only deterministic routing for all active in-flight changes (computing module source digests records the work tree into temporary index copies outside the project, and git runs the project's clean filters and `hook.<name>` hooks while doing so).
  - **Key Details**:
    - Reports current lifecycle node, suggested next station, blocking gates, and specific reasons.
    - Supports scale-specific routes (`quick` skipping plan to tasks, `backfill` entering at promote).
    - Displays registered `issue` trackers; reports malformed metadata per change without crashing.
    - Lists each change's unresolved `quality_log` WARNs under `warn:` — the latest entry per skill still at WARN, a plan sign-off entry never counting as that latest entry — so a station's Entry Gate surfaces prior warnings without re-reading the log itself.
    - Names the next station's canonical Skill under `action:` — `invoke skill prospec-<name>`, loaded the way the running host loads skills. The identity is present for every route that names a next station, including one whose project configures no agent, because it does not depend on a deployment root.
    - Prints the resolved skill file under `fallback:` — the file to read when the host has no skill mechanism, or when that mechanism is unavailable. Absent when `next` is null or the project configures no agent; never a hardcoded skills directory. `status` states no host capability of its own: which route applies is declared per host in the generated entry config's Station Transition Protocol.
    - Prints one fixed `context:` line for every route whose `next` is not null, after the `action:` and `fallback:` lines: the next step starts from the status output and the change's artifacts, and a new context is preferred when moving on from another station. Absent when `next` is null (a human halt or a terminal change); `--json` carries no field for it.
    - Prints the next station's reference map under `read:` — each load point that station reaches, the deployed path to read, why, and any condition `status` cannot decide. Filtered by the change's known scale, resolved under the same configured host the `fallback:` line names; absent when `next` is null or the project configures no agent, empty for a station that ships no reference. A station's instructions arriving never implies its references arrived.
    - `--json` emits the whole status report (including each change's `nextSkill`, `unresolvedWarnings` and `nextReferenceMap`) to stdout for machine consumption.
    - With nothing in flight, reads `prospec-report.json` and reports its STATE: how many findings `--auto-draft` would draft, or that the report is unreadable or was generated against different code (compared by `change_digest`). A report it cannot trust is reported as such, never as an absence of drift.
    - When a station recovery loop (verify below-bar, plan verifier flaws, tasks verifier flaws) reaches `workflow.max_station_retries` (default 3), `status` routes to `next: null` with stable code `ESCALATE_TO_HUMAN`, printing a HALT directive and failure summary rather than looping back.
    - Every escalation decision block — on `status`, `change log`, `verify record`, `review merge` and a refusal — ends with the same fixed handling rules after its exits: present the block to the developer and stop; an observed escalation and a report warning grant no attempt; replaying a recorded event consumes no grant; resolving the event expires its unused grants. While a grant for the pending event is still available, the stop rule is replaced by one saying the grant authorizes one new attempt. `--json` carries the same rules in the decision's `handling_rules`.
    - At `implemented` before review, and again at `verified`, a knowledge-sync gap `prospec-knowledge-update` cannot repair — an absent scope declaration, a non-canonical REQ id, an unreadable `module-map.yaml`, a `related_modules` name the map does not register and no ADDED REQ introduces as a new module — routes to `next: null` with stable code `KNOWLEDGE_INPUT_INVALID`, printing a HALT and every gap's cause and repair, one reason per code (each keeps its own code); stale modules still route to `prospec-knowledge-update` (`KNOWLEDGE_UNSYNCED`).
    - **Planning stations after upgrade.** After resolving any required direction, `status` and `status --json` hold a missing verifier result at plan (`PLAN_VERIFIER_PENDING`) or tasks (`TASKS_VERIFIER_PENDING`). Run the verifier and record PASS or WARN via `prospec change log --skill prospec-plan --verifier-report <file>` or `prospec change log --skill prospec-tasks --verifier-report <file>`. Quick skips plan, backfill skips both, and later stations need no retroactive reports. Break-Glass authorizes one retry. Historical unstructured Manual override WARN retains its legacy interpretation without a pending escalation.
    - **Required corrections.** Resolve higher-priority gates such as `ESCALATE_TO_HUMAN` or `AWAITING_HUMAN_PLAN_SIGNOFF` first. When outstanding corrections determine the route, `status --json` shows `confirmation` for the active station. The verifier’s `change log --json` also reports pending corrections, with `attemptId`, `mandatory`, `count`, `limit` and `halted`. Below the limit, follow the station’s pending route. A newly authorized direction requires a full audit. At the limit, `AWAITING_HUMAN_VERIFIER_DECISION` stops verification with `next: null` until you decide how to handle the entire list. During an implementation scope change, use the verifier’s `change log` output while keeping the current status.
    - **Plan direction.** For standard and full changes, `PROSPEC_PAUSE_AT` takes precedence (empty or `none` disables the routine pause). Otherwise a verified `ai-proposed` Premise or `workflow.pause_at: [plan]` triggers it. `AWAITING_HUMAN_PLAN_SIGNOFF` requires a direction before verification. `PLAN_VERIFIER_PENDING` requires a current report on the selected plan and confirmation of mandatory fixes. Both `change tasks` and `change status tasks` enforce the same gates. Scales without a plan skip direction approval. An invalid pause value makes `status` (and `--json`) exit 1 with an error naming the source, the bad value and the valid stations — and no report — even with nothing in flight. `next: null` on a non-archived change always carries `ESCALATE_TO_HUMAN`, `AWAITING_HUMAN_PLAN_SIGNOFF`, `AWAITING_HUMAN_VERIFIER_DECISION` or `KNOWLEDGE_INPUT_INVALID` — match on `code`.

- **`prospec change story <name> [options]`**
  - **Purpose**: Scaffold a new change directory with `proposal.md` and `metadata.yaml` (`status: story`), or capture/amend acceptance scenario baselines.
  - **Scaffold Options**:
    - `--description <d>`: One-line summary of the change.
    - `--related-module <m>...`: Declare the complete related-module list (repeatable); written only at creation — correct it later with `prospec change related-modules`.
    - `--no-related-modules`: Declare no related modules; mutually exclusive with `--related-module`. Creation requires one of these two forms and refuses omitted scope before writing.
    - Use `--from-backfill-draft` once after human review. The named directory must contain only a valid `backfill-draft.md` with no clarification markers. Supply at least one `--related-module`. Empty scope and freeze/amend are incompatible. The CLI creates `story/backfill` metadata then a proposal, preserving the draft. Resume through `prospec status` after interruption.
    - `--issue <ref>`: Register associated Issue / Ticket tracking identifier.
  - **Baseline Management Modes** (mutually exclusive with creation options):
    - `--freeze-scenarios`: Freeze substantive acceptance scenarios from `proposal.md` into `metadata.yaml` `acceptance` baseline (revision 1, origin: `story`). Refuses placeholders, unauthored content, missing `**Acceptance Scenarios:**`, duplicate/invalid IDs, or when combined with create-only flags. Idempotent on identical content; refuses differing content without amendment.
    - `--amend-scenarios`: Controlled amendment to record a new baseline revision for an already-frozen story. Requires `--reason "<text>"` and `--expected-digest <sha256>`. Audits both previous digest and new revision identity; does not rewrite `proposal.md`. `origin` records only whether capture happened at `story` (any later capture records `origin: late-capture`). Verify uses the current revision’s `captured_status` from `tasks` onward to identify late capture. A `plan` amendment still qualifies for S.
    - `--reason <text>`: Justification text explaining the scenario amendment (required with `--amend-scenarios`).
    - `--expected-digest <sha256>`: Expected sha256 digest of the current baseline revision to guard against concurrent or stale overwrites (required with `--amend-scenarios`).
  - **Baseline Gates & Lifecycle Rules**:
    - Entering `plan` (or `tasks` for `scale: quick`) requires a frozen baseline (`--freeze-scenarios`). Unfrozen stories are refused with remediation instructions.
    - **Legacy limitation**: Pre-existing changes without an `acceptance` baseline in `metadata.yaml` are admitted with an explicit limitation disclosure (`baseline unavailable`), but cannot be implicitly captured. Missing baseline caps the verification grade below S (S is unreachable; Grade A remains possible within the WARN budget).
    - **Terminal refusal**: Changes with `status: verified` or `status: archived` refuse any baseline freeze or amendment without lifecycle rollback (new requirements must be handled in a new change).
    - **Traceability vs. Permission Isolation**: Baseline revisions and digest tracking establish deterministic auditability and evidence provenance across SDD stations, but do not provide process sandboxing or filesystem privilege isolation.

- **`prospec change plan [--change <name>] [--force]`**
  - **Purpose**: Scaffold `plan.md` and `delta-spec.md`, advancing status to `plan`.
  - **Safety Rules**: Refuses to overwrite existing files unless `--force` is passed; refuses outright for scales where plans are forbidden (`quick` routes to `change tasks`, `backfill` to `prospec-promote-backfill`); refuses if acceptance scenarios have not been frozen (`prospec change story <name> --freeze-scenarios`) unless the change is legacy (no `acceptance` key).

- **`prospec change tasks [--change <name>] [--force]`**
  - **Purpose**: Scaffold `tasks.md`, advancing status to `tasks`.
  - **Key Details**: `quick` changes decompose directly from `proposal.md` (`story → tasks`); refuses to overwrite without `--force`; rejected for `backfill`.

- **`prospec spec show <feature> [--req <ids>] [--story <ids>]`**
  - **Purpose**: Read-only, targeted slice reading of Feature Specs (token-efficient reading).
  - **Key Details**:
    - `--req <ids>`: Quotes only specified requirement IDs (comma-separated or repeated).
    - `--story <ids>`: Quotes complete User Story blocks.
    - Prints full spec when no selector is given; exits 1 on unmatched selectors to prevent false "unspecified" assumptions.
    - Used by verify and archive stations to avoid loading entire multi-thousand-token specifications.

- **`prospec constitution show --station <s> | --rule <name>`**
  - **Purpose**: Read-only Constitution slice for one station's Startup Loading (new-story, plan, tasks and review run it), or one rule by name.
  - **Key Details**:
    - The slice keeps every section outside `## Principles` verbatim and, inside it, each rule that declares `stations: all`, names the station, or declares nothing on its `**Verify**:` line; only a rule naming other stations is dropped. Station names are the `SDD_STATIONS` vocabulary; `--station` and a rule's `stations:` tokens resolve the same way (`new-story` resolves to `story`), and an unknown declared token is left as written for `constitution-severity` to WARN on.
    - **Fail-open**: with no `## Principles`, no `stations:` declaration, or no rule for the station, stdout is the whole file byte-for-byte, stderr carries one `WARN` naming the reason, and the exit is 0 — the output is never empty. As in every formatter, CR and other control bytes are stripped, so a CRLF file is not byte-identical.
    - Nothing is added to stdout (no trailing newline); stderr names how many undeclared rules a slice kept and ends with `tokens: slice <n> / full <m> (estimateTokens)` (`tokens: full <m>` on fail-open). An unknown station or rule exits 1 listing the valid names.
    - Measured with that `tokens:` line on this repository (2026-09-27): the Constitution is 3,949 tokens; the story / plan / tasks / review slices are 1,797 / 1,627 / 1,649 / 1,627.

- **`prospec archive --pending --dry-run`**
  - A normal S/A `verify record` points here. `status --json` exposes `verifiedCount` and each verified change's `archiveWaitDays` in UTC calendar days since its latest S/A, or `null` for a missing, invalid or future date.
  - This read-only local preview rejects names, `--merged`, `--allow-incomplete` and `finalize`. An empty set reports zero. Blockers cause exit 1. Confirmed review, test or delta baseline mismatches count once per change. Missing or unprovable evidence and failed tests alone do not count as stale.
  - Archive requires readable regular files for `metadata.yaml`, `proposal.md`, `delta-spec.md` and `tasks.md` when present. Scale-specific omissions remain valid. Replace any symlink at these paths before retrying. Pending discovery excludes changes whose metadata cannot establish `verified` status. Name the change in a dry run for the diagnostic. Attachment symlinks are copied verbatim.
  - In a quick proposal, put one declaration per line under `## Spec Impact`, for example `- MODIFIED REQ-CLI-001` or `- REQ-CLI-002 + ADDED`. The CLI reads a leading declaration in either order. Check free-form prose and semantic overlaps manually.
  - Resolve overlapping REQs in delta routes or quick Spec Impact before selection. Discovery applies ordinary checks. A stale result after a merge can still warrant a named preview below. The CLI preflights the named set and rechecks each target before writing. Earlier writes can stale later evidence. Retain the results for review by change, Feature and REQ.
  - Inspect history and shared sync failures before retrying. Retry only safe unpublished items by name. Resume published items from the original bundle and complete summary and semantic review before each `prospec archive finalize <name> --bundle <identity>`. Stop when progress is uncertain.

- **`prospec archive <name...> [--dry-run] [--merged <name>=<full-oid>...]`**
  - **Purpose**: Archive a `verified` change. For legacy records, `--allow-incomplete` waives only `metadata-completeness`. A pending escalation or a latest grade of B, C or D still blocks archive.
  - Immediately after a Git merge or later, repeat `--merged <name>=<full-oid>` once per mapped change. Supply the full object ID of its actual merge commit. Malformed values, duplicate names, names outside the selection and combinations with `--pending` or `finalize` are rejected before writes.
  - For example, preview with `prospec archive a b --dry-run --merged a=<oid-a> --merged b=<oid-b>`. Check each target, scope, separate review and test decisions, reasons and next steps. After confirmation, keep the same mappings in `prospec archive a b --merged a=<oid-a> --merged b=<oid-b>`. Unmapped changes use ordinary checks. Knowledge, delta-spec, latest grade and conflict checks still apply.
  - **Behavior**:
    - Copies, verifies and publishes the complete bundle to the corresponding main worktree project’s `.prospec/archive/{date}-{name}/`, then cleans the source; generates the summary scaffold and sets `status: archived`. Use returned `archivePath` and `archiveIdentity`, never reconstructed dates or cwd paths. Spec/Knowledge writes stay in the executing source project.
    - Performs mechanical Feature Spec sync: merges delta-spec `**Spec:**` blocks into feature specs and emits two worklists on stderr (kept bodies requiring convergence, and replaced bodies omitting prior bullets).
    - Preflight refuses the change before bundle transfer when a REQ is refused or a replacement drops undeclared behavior. The underlying sync helper holds the entire affected feature, including a new feature with valid sibling routes; unrelated features remain independent at helper level. Dry-run applies the same refusal boundary.
    - Bootstraps a missing `feature-map.yaml` from known module prefixes in the mother specs and their registered readable slices. Missing or unsafe slices retain the reader's fallback. An existing map, including curated modules, prefixes and comments, remains byte-identical.
    - Syncs `product.md` `## Feature Map` (refusing safely on ambiguous headers, unclosed code blocks, or missing directories).
    - `--dry-run`: Previews all planned file modifications without writing; exits 1 if change is not verified.

- **`prospec archive finalize <name> [--bundle <identity>] [--dry-run]`**
  - **Purpose**: Post-judgment archive finalization (runs after human summary edits and REQ convergence).
  - **Identity**: Run in the original source project with returned `archiveIdentity` passed as `--bundle`; known foreign origins, ambiguous bare names and incomplete publication refuse. Finalize before removing the source worktree.
  - **Key Details**:
    - Copies finalized `summary.md` to `specs/_archived-history/` for version-controlled audit trails.
    - Reconciles `story_count` and `req_count` against complete final spec bodies, including registered slices. Only an explicit `status: deprecated` allows a positive declared counter to become zero; active, absent or unknown status retains positive-to-zero refusal with the spec unchanged.
    - Refreshes the product `## Feature Map` after semantic graduation to list active features, preserving authored content outside that region apart from `last_updated`; a missing product file is bootstrapped with the existing format.
    - Reconciliation refusals and product-sync declines remain visible on stderr under `--quiet` without changing exit status. A decline leaves the product untouched: apply the named remedy, re-run finalize and then confirm the final map. `--dry-run` previews the same decisions without writing.
    - Refuses to execute if `summary.md` is still an unmodified template scaffold.

- **`prospec history paths [--json]`**
  - **Purpose**: Read-only source and canonical history roots. JSON is `{paths, diagnostics}`, including `paths.archiveRoot`, `paths.abandonedRoot`, `paths.operationsRoot` and `projectPrefix`. Linked worktrees use the same relative project in the main worktree; active changes, configuration, specs and Knowledge stay in the source. Missing main projects, bare repositories and unsafe topology refuse without local fallback.

- **`prospec history import --from <project-root> [--dry-run] [--json]`**
  - **Purpose**: Import legacy local history from a registered worktree sharing the Git common-dir and `projectPrefix`. Preview with `--dry-run`; execution copies only, retaining sources and original identities/metadata/retry digests. Identical complete copies deduplicate; conflicts and incomplete data refuse. Marked modern bundles do not support noncanonical relocation. JSON reports each entry outcome; partial failure exits nonzero.
  - **Retention boundary**: Does not restore work or automatically reclaim a writer claim. Inspect reported source, staging, final and operation paths after failure. Storage in the main worktree is not backup of the main repository or Git objects.

- **`prospec change scale <quick|standard|full|backfill> [--change <name>]`**
  - **Purpose**: Write the selected complexity scale to `metadata.yaml` (in-place edit preserving comments). Draft-First selects autonomously, interactive mode uses the human's decision, and `prospec change auto-draft` assigns from the triggering check; this command writes the explicit scale supplied.
  - After `story`, a scale change must preserve the required planning stations. Switching between `standard` and `full` preserves them. Switching to or from `quick` or `backfill` requires a new story. The CLI also refuses a new scale that forbids files already present in the change.

- **`prospec change related-modules [module...] [--no-related-modules] [--change <name>]`**
  - **Purpose**: Replace an existing change's `metadata.yaml` `related_modules` with the given list — its only writer after `prospec change story` creates the change.
  - **Behavior**: Every name must be a registered module (a `module-map.yaml` entry, or a `modules/<name>/` directory when there is no map), matched case-insensitively and written in the module's own spelling; a module map that cannot be read, parsed or validated, or that resolves outside the knowledge root, refuses with that cause. This is a complete replacement: registered entries may be removed, and `--no-related-modules` explicitly writes `[]`. An omitted list and empty flag, or their combination, refuses. Absent legacy scope becomes declared scope even for `[]`; repeating the same declared list is a byte-identical no-op. Refusals preserve the file; lifecycle and unrelated fields stay unchanged, with no reason, history or `quality_log` entry added. Reconcile the proposal against the actual committed range and uncommitted diff; changing attribution without changing commitments is bookkeeping, while requirement reduction still follows human re-scope and scenario amendment rules. A declaration does not prove completeness or override independent REQ classification and affected-module unions.

- **`prospec change status <to> [--change <name>]`**
  - Advance one applicable station at a time. A pending escalation blocks advancement. Leaving `plan` or `tasks` requires a verifier PASS or WARN for that station with no outstanding corrections. Entering `implemented` requires `tasks.md` or a validated backfill promotion scaffold with a successful, clean trust-zone probe.
  - Repeating the current settable status changes nothing. A backward request reports the next valid target, if any. A forward jump over a required station directs you to `prospec status`. Only `prospec verify record`, `prospec archive` and `prospec change abandon` can set `verified`, `archived` and `abandoned`, respectively.
  - **Test gate on `implemented`**: besides every code task being checked, the change needs a fresh green `test_attempt` — the latest attempt passed with exit 0, linked to its `test_provenance`, against the current snapshot. Missing, stale, running or failing evidence is refused (exit 1) with the remediation `prospec check --record-tests --change <name>`, metadata untouched. Two explicit exemptions advance with a `tests: not-adjudicated` WARN (producer `prospec-test-gate`, deduplicated per entrance and reason, written in the same metadata write as the status): no resolvable test command, or a proven backfill (`backfill-draft.md` present). A known non-zero failure is never exempt; `scale: backfill` alone buys nothing.

- **`prospec change abandon <name> --reason <text> [--overturned <field>]`**
  - **Purpose**: Ends an attempt after preserving staged/unstaged binary patches and changed work bytes within the Prospec project root (excluding monorepo siblings). Original artifacts, preservation and reasons use the corresponding main worktree project’s first available `.prospec/abandoned/YYYY-MM-DD-name/`; use returned `archiveDir`, then `-2`, `-3`, …; incomplete attempts still block retry and allocation races refuse without overwriting. Source cleanup follows verified publication. Partial failures report source/staging/final/operation paths for manual reconciliation; never automatically unlock or restore.
  - **Success output**: Normal output reports the preserved count; JSON adds `preservedFileCount`, the captured manifest entry count (including deletions/symlinks, excluding gitlink pins). It is not the live dirty-file count, and zero does not imply a clean work tree. Quiet output remains silent. The work tree is not restored: inspect the preservation data and make a human decision to keep or restore the work using version control. The output itself states that restoring requires the developer's explicit authorization and that a decision already given is reused; an unstaged patch alone is not a complete rollback.
  - **Failure output and help**: An incomplete abandonment prints its phase and paths, then states that nothing is unlocked automatically and that the reported paths are inspected before any retry. `prospec change abandon --help` states the order the command works in: save work, stage metadata, verify and publish, clean the source.
  - **Limits**: Unsupported Git inputs refuse; the command performs no rollback or tracker write. Same-issue new Stories report prior reasons and require Premise `retry_difference` on every scale.
  - **Submodules**: A clean submodule inside the project is recorded in `preservation/gitlinks.json` — its path and the commits HEAD records, the index records and the submodule has checked out (null when absent or uninitialized) — never as preserved files; a submodule with uncommitted, untracked, skip-worktree, assume-unchanged or unmerged work, or a non-empty submodule directory without `.git`, refuses. Restoring a recorded pin needs that commit to still exist: `git submodule deinit` keeps the module's repository, but a commit reachable only from its detached HEAD is lost once that HEAD moves on and garbage collection prunes it.

- **`prospec change direction [--change <name>]`**
  - Use `--request "<scope>"` to record commitments, assumptions and a question before verification. For two or more concrete approaches, show the table, reasons for exclusions and decision summary before asking for an explicit choice. For one approach, show a short summary. On resumption, reuse the pending request and present the same material again.
  - Use `--select <option> --request-id <id> --note "<reply>"` to answer the current request. Choose a valid candidate, a defined hybrid or `plan` for `standard` without formal candidates. When comparing approaches under `plan`, identify the actual choice in the request or reply. This appends to `metadata.yaml` under `plan_directions` and leaves `quality_log` and `decision.json` unchanged.
  - For a material change, add `--new-decision` to `--request`. Explain the impact and resolve only the new question. A new authorization needs a new full audit, even if returning to an earlier choice.

- **`prospec change log --skill <station> (--result <PASS|WARN|FAIL> | --verifier-report <file> | --signoff <option>) [options]`**
  - **Purpose**: Append a structured `quality_log` entry in `metadata.yaml`. The CLI refuses `--skill prospec-verify` with `--grade`. Only `prospec verify record` can record a verification grade.
  - **Options**: Supports `--warning <w>`, `--grade <g>`, `--dimension n=r`, `--criticals-found <n>` with canonical key ordering; free text is serialized as YAML data by the yaml library (quoted only when YAML requires it), so metacharacters cannot corrupt the file; this command writes YAML, not a Markdown table, so no table escaping applies. For `prospec-review`, `--criticals-found`, `--criticals-fixed`, and `--majors` are treated as expected-value audit inputs rather than direct writes: any mismatch against the CLI-owned counts recorded by `review merge` appends a `log_mismatch` warning and coerces the result to at least `WARN` without overwriting the recorded counts, and the appended close entry carries no count fields.
  - **`--verifier-report <file>`** accepts a JSON report with a `PASS`, `WARN` or `FLAWS` verdict, evidence and optional warnings. The CLI rejects invalid reports before writing. Use this option alone as the verdict source, without `--result` or composed-entry fields. It records `FLAWS` as `result: FAIL`. The station must recover under the existing retry and escalation rules. A reasoned Break-Glass grant permits one retry of a pending event and leaves the verdict unchanged.
    - For a full audit of plan or tasks, omit `kind` and supply exactly the station’s dimensions, each with a result and rationale. Keep rationales and warnings within the single-line length limit.
    - List outstanding corrections as distinct, nonblank strings in `mandatory`. Omit it or supply `[]` when clear. A `PASS` cannot carry outstanding corrections. For an authorized plan, supply `direction` on both report kinds with `request_id`, `selected_option`, `plan_sha256`, `delta_sha256` and `mandatory` (use `[]` when clear). Put the list only inside `direction` in this case.
    - For a scoped confirmation, replace `dimensions` with `kind: "confirmation"`, `base_attempt_id`, `diff_check` and a nonempty `fixes` array of `{item, fixed}` objects. Use the preceding accepted report’s `attempt_id` at that station, whether full or confirmation. Cover each of its mandatory items exactly once, with no extras. Any `fixed: false` requires `FLAWS`. After `FLAWS` or loss of the prior snapshot, run a full audit.
    - Add `tasks_sha256` for a tasks confirmation. For plan, add `plan_sha256`, `delta_sha256` and `spec_check`, keeping the same direction and candidate where applicable. Compute lowercase SHA-256 hashes of the current UTF-8 files.
    - At a verifier decision halt, wait for the developer’s explicit decision on every item before checking again. Add `--resolve-attempt <id> --resolution "<reason>"` to the next `--verifier-report` command, even for a replacement full audit. Use `confirmation.attemptId` and a nonblank explanation. The CLI rejects stale, partial or unsolicited decision flags. It records `verifier_resolution` alongside the new verdict in one `quality_log` entry. New mandatory findings on a further confirmation require another decision.
    - `quality_log` records `verifier_verdict` and `verifier_kind` (`full` or `confirmation`). Legacy plan reports without a kind count as full for statistics only and retain their sign-off rules. Plan reports bind `audited_plan_digest` to `plan.md` and `delta-spec.md` and stamp `audited_option` for a candidate. An accepted replay returns its receipt and current confirmation state without adding a round or granting permission.
  - **`--signoff <option>`** signs an audited version only on explicit instruction with `--skill prospec-plan`. It cannot replace a required `change direction` choice. Plan reports and version signatures are rejected at story. Signing `plan` reads no candidate files. A valid legacy signature still counts for its version without direction history. For a later implementation scope change, sign the re-audited selection. The CLI checks the latest successful report, current plan and delta, and any candidate set and audited option. A candidate signature updates `graded_by` in decision.json before appending `signoff_option`, `signoff_plan_digest` and optional `--warning` notes to `quality_log`. A conflict can leave the decision published without the signature.
  - **Publication failures**: `METADATA_WRITE_FAILED` and `SIGNOFF_WRITE_FAILED` exit non-zero. Text and JSON expose the same actual milestones: `error.publication.metadata: { metadataPath, claimPath, metadata_published }` and `error.publication.signoff: { metadataPath, decisionPath?, decision_published, metadata_recorded }` (each appears when applicable). A successful metadata rename followed by claim cleanup failure still reports `metadata_published: true` and, for sign-off, `metadata_recorded: true`. Published decisions remain on disk; no rollback or automatic retry occurs. Inspect `prospec status` and current inputs before retrying. For an abandon error, a published private-staging metadata target does not mean the terminal bundle was published; retain the outer operation's paths and phase.
  - **Shared metadata publication**: Participating metadata Document writers use a target-adjacent exclusive claim. A busy claim fails immediately and identifies its path; only its owner releases it. After a crash, confirm the writer has ended before manually reconciling a leftover claim; there is no automatic unlock. Direction writes, plan and tasks reports and version signatures additionally recheck their inputs inside the metadata claim; the shared claim does not add revision checks to other writers or provide a cross-file transaction.
  - **Metadata preservation**: Extensible metadata objects preserve unknown values, including escalation variants, accepted receipts and abandonment subrecords. Metadata validation rejects own `__proto__` at modeled object layers; opaque unknown values and raw `test_policy` remain preserved without recursive inspection. Retry links stay closed, and fresh-evidence policy validation stays strict. Appending leaves other entries unchanged; same-round counts retain unknown nodes/comments while clearing omitted modeled fields; retained aliases into replaced nodes refuse the metadata update, for every writer that replaces an owned subtree. Freeze/amend retain baseline/history extras. Recording new provenance, complete test-attempt snapshots or terminal abandonment replaces that owned subtree, including its extras. Document writes retain untouched comments; object writes preserve values, not YAML layout/comments.
  - **Gate scope**: the gate is **per-change** — a sibling change's stale evidence never blocks this one. (`prospec status` is what prefixes its routing reason with a `[CODE]` marker.)

- **`prospec change progress [--complete <task>] [--change <name>]`**
  - **Purpose**: Track and update code-task progress in `tasks.md`.
  - **Key Details**:
    - Reports ratio (X/Y, automatically excluding `[M]` manual and `[V]` verification tasks) and next task.
    - `--complete <task>`: Toggles exactly one specified task checkbox.

- **`prospec change delegate (--station <review|verify> --role <role> --round <n> | --receive <stem> | --spawn-failed <stem> --reason <text> [--accept-current-tree]) [--change <name>]`**
  - **Purpose**: Record every review/verify delegation, detect protected repository changes at receipt, and keep checkpoint copies for human recovery. It works the same on every host and never writes the working tree, the index, HEAD or refs; every mode runs its git reads with optional locks disabled, so a read-only `.git` is enough.
  - **Issue**: normalizes `--role` (lowercase; other characters become `-`), records the pre-spawn repository state — content digest, HEAD (with any in-progress operation), index (no stat data), local refs other than remote-tracking and prefetch ones, and every stash entry — writes a checkpoint under `.prospec/changes/<name>/.delegated/<stem>.checkpoint/` (byte copies of every uncommitted and untracked non-ignored file, the deleted-path list and the raw index, each copy's sha256 recorded in the ticket), builds a snapshot (a shared clone under the temporary directory, hooks and push disabled) and prints the stem (`<station>-<role>-<round>-<attempt>`), the absolute payload path and the absolute snapshot path. It refuses while any open or refused latest attempt of the change no longer satisfies its baseline policy, in a shallow repository, under a live split index, with a tracked file marked assume-unchanged, with no index yet, with a deleted path beneath a directory that was replaced (commit or revert the replacement first), and when the snapshot does not reproduce the tree or cannot be read back — each with its named reason.
  - **Receive**: only the open latest attempt; a proved protected difference refuses it as mutated — even with no payload — naming each facet with its pre-spawn and current values and the checkpoint path, and the flow stops: the orchestrator recovers with git and the checkpoint files only with the human's consent. Necessary facts that cannot be read without a proved protected difference, or a payload not yet written or not yet complete JSON, leaves it open; a schema failure or a payload older than the ticket refuses it (exit 1). A refused ticket keeps its snapshot and checkpoint.
  - **`--spawn-failed`**: ends an open or refused ticket — first appending a `prospec-delegation` WARN — and refuses while protected state differs or necessary facts are unreadable; `--accept-current-tree`, passed only on an explicit human instruction, ends it anyway together with every refused sibling and every sibling that returned with an unreadable facet, keeps each one's checkpoint and prints its path, and is refused while another delegate may still be running.
  - **Versioned policy**: new V2 tickets capture worktree topology and retain bounded issue/receive/failure observations, including allowed ref OIDs and stash prefixes; pending/refused evidence writes must succeed. Protect the union of before/after current branches from HEAD and topology; content, HEAD, index and non-branch refs (tags included) stay protected. Other local branches are outside protection regardless of sibling activity or baseline existence: additions, moves, renames and deletions use `non-current-branch` with exact ref names and old/new OIDs; before/after HEAD and topology must be readable. Unused backup branches are also outside V2 protection. Stash additions require a valid sibling and the complete baseline sequence as suffix (order and duplicates preserved); single-worktree stash changes remain protected. Proved protected differences take priority over unreadable topology; missing required topology blocks issue or leaves receipt pending even with zero raw diff. Ordinary failure refusal writes evidence only, without WARN or cleanup. V1 tickets keep exact five-facet equality and their old shape; V2 is revised directly, without a new ticket version. End outstanding attempts through the existing authorized lifecycle before changing CLI versions; then use consistent CLI versions and issue new tickets. Historical `baseline-sibling` and `new-sibling` reasons remain readable; older CLIs may reject `non-current-branch`. No automatic acceptance, unlocking, ticket migration or historical receipt rewriting/rejudgment. The CLI cannot distinguish the two V2 releases; undrained attempts use the revised policy at their next assessment. Endpoint facts do not identify the actor; topology-bracketed capture retries once but is not atomic.
  - **Sinks**: `review merge` and `verify record` settle their station's tickets before every other refusal — writing nothing while any latest attempt is open or refused — then mark every live attempt consumed; their normal output always carries one delegation line.
  - **Limits**: it detects and preserves; it prevents nothing and restores nothing, and it guards against an accidental or buggy delegate, not a malicious one. It does not see ignored files (an ignored `prospec-report.json` included); `.prospec/` artifacts, tickets and checkpoints included (a delegate that edits its own ticket or another CLI record there can make its receipt pass); the repository's `.git/config`, hooks and `info/exclude` (a hook or command a delegate sets there, such as `core.fsmonitor` or a reference-transaction hook, runs in the CLI's own receive git calls and in every later git call); repository metadata under `.git` that no facet reads (`.git/shallow`, `info/grafts`, `info/attributes`); a process that outlives its delegate (one still running after `--spawn-failed` or after a newer attempt superseded it, or a background process it started), which can change the tree after the receipt; a change the delegate reverted before returning; content outside the project; or pushes to any remote (remote-tracking refs are not a facet) — while tags a `git fetch` auto-follows do change the refs facet. Delegations of several changes running at once in one repository are not isolated from one another.
  - **Submodules**: a repository with a git submodule is issued no ticket, because a snapshot checks out no submodule files: review and verify grade in-session, which caps verify at grade A.

- **`prospec review merge --findings <file> [--focus <file>] [--round <n>] [--max-fix-induced-ratio <r>] [--max-rounds <n>] [--max-flips <n>] [--lenses <list>] [--json] [--change <name>]`**
  - **Purpose**: Merge review round JSON findings into cumulative `review.md` table.
  - **Escaping**: inside a table cell `|` is written as `\|` and a newline is flattened to a space; identity is the finding `id`, never the location text; the success output adds one line when at least one cell was escaped.
  - **Command storage**: Supply the original `repro` command in findings JSON. The artifact's `Repro (JSON)` column stores a JSON string before table pipe escaping; an empty cell means absent. Carry-forward preserves boundary whitespace, tabs, backslashes and pipes; the structured CLI digest returns the decoded command, with existing sanitization on terminal output. The legacy `Repro` column retains prior parsing, including JSON-looking commands. Malformed/non-string/empty/multiline JSON or duplicate/mixed repro columns refuse before merge without changing artifact or metadata. Readers and writers must use CLI builds supporting this header; earlier builds do not recognize it, and historically trimmed commands cannot be recovered.
  - **Key Details**: Deduplicates by identity key, stamps each finding's `Origin` round, keeps maximum severity, preserves findings across rounds, records invoked lenses, and evaluates the circuit breakers (fix-induced ratio / oscillation flips / critical round threshold / persistent test failure) to emit an EscalationReport when tripped. On each merge, the CLI automatically writes or updates the round's `quality_log` counts entry (`criticals_found`, `criticals_fixed`, `majors`, `round`) in `metadata.yaml` (idempotent by round number). When the cumulative findings table has 0 rows, the CLI also automatically injects an artifact-language clean review sentence into `review.md`.
  - **Delegation**: before every other refusal it settles the review delegations (`prospec change delegate`): an unreceived or refused latest attempt refuses the merge and writes nothing; otherwise the output carries one delegation line — the received, failed and human-accepted counts and how many attempts were refused as mutated, or that the round was not covered by delegate mutation detection.
  - **Test gate**: after the input and round-sequence refusals (which write nothing), every merge requires the change's fresh green `test_attempt` or one of the two explicit exemptions (no resolvable test command, proven backfill), which merge with a `tests: not-adjudicated` WARN. An initial test refusal exits 1 with `prospec check --record-tests --change <name>`; it may write the bounded test-failure metrics (`test_failures`, `test_failure_ids`) inside `review.md`'s metrics comment — never a findings merge or round advance. The count is of the distinct failed attempts review merge itself observed (a replayed attempt id never counts twice, a fresh green resets it, an exemption or loop rollover does not); at the default threshold of 3 the refusal also reports `persistent_test_failure` with `ESCALATE_TO_HUMAN`. No threshold flag exists. A malformed or duplicate metrics comment is refused before any write. After an exemption WARN is persisted, a later refusal retains that WARN and reports the warning-only outcome. Consult the refusal reason for completed writes; any completed artifact write remains on disk.
  - **Lens declarations**: An accepted merge with `--lenses` canonicalizes accumulated known aliases and preserves unknown spelling and order. Omitting it leaves prior declarations unchanged; rejected requests do not normalize them. Finding labels, identity, evidence and receipt digests retain their original semantics.

  - **Review scope** — Omitting `--focus` requests full review of the cumulative diff. For a new focused round, the first N rounds of this loop must have accepted full reviews (`workflow.max_full_lens_rounds`, default 2), and `review.md` must match its last accepted receipt. There must be an outstanding critical or major. Report every unresolved ID in the findings array, including minors.
  - **`--focus <file>`** — Submit a separate JSON object for a bounded fix with unchanged contracts. Review the complete affected functions, scan for the same defect and check downstream effects, including unchanged callers. Required lenses and regression tests still apply. For example, save this as `focus.json` and use `prospec review merge --findings findings.json --focus focus.json`.

    ```json
    {
      "changes": [{"path": "src/lib/parse.ts", "functions": ["parse"]}],
      "companions": [{"path": "prospec/ai-knowledge/module-map.yaml", "kind": "stamp", "evidence": "Only last_verified changed"}],
      "bounded": true,
      "contract_changed": false,
      "predicate": "Find fields parsed before trimming whitespace",
      "ripple": "Checked the unchanged importer and its empty-field handling"
    }
    ```

    Use unique, normalized project-relative paths. The CLI requires at least one behavioral change and checks that all such files map to one known module. Ties between equally specific owners, blank owner names and duplicate module names for a matched owner require full review. List optional mechanical companions separately, with evidence per file for a pure `stamp` or generated `count` update. The reviewer checks completeness and actual impact. For cross-module changes, changed contracts, uncertain scope or a rejected declaration, perform a full review before submitting full findings.
  - **Scope history** — `review merge --json` reports `reviewScope` with `mode`, `in_loop`, `prefix`, `limit` and `major_stop`. Focused rounds add `files`, `companions` and `focus_digest`. In `status --json`, each change's `review.fullLensRounds` gives the current prefix and `review.rounds` adds the cumulative `round` to each available summary. Text output shows the prefix and the basis for each mode, for example `prefix=2` and `#3 focused (in_loop=3, local, files=1, companions=1)`. Verify cites available summaries without changing the grade. Legacy rounds without scope data remain unknown.
  - **Review handoff** — The digest details incoming criticals. Counts include re-reported fixed rows. An empty array leaves earlier findings intact. A breaker trip or any unresolved critical or major in the merged table (including deferred majors) yields WARN. Handle trips first. When a critical or major needs a fix, include every unresolved minor in the same batch. In either mode, list remaining minors, record the baseline and stop at the first clean passing round. `check --record-review` requires a matching latest PASS merge and no pending escalation. It records the accepted attempt ID, so a new loop starts at 1 even if the content is unchanged. A new accepted merge retires both review and delta-spec baselines until recertification.
  - **Round limits** — `--round` selects the current or next in-loop round. If omitted, the CLI repeats the current round until `change log` closes it. If there is no recorded round on an initial or legacy run, you may start at 1–5. Skipped rounds never count toward the full prefix. The CLI refuses a sixth round, explicit or inferred, even with a grant. If another round is needed at 5, re-scope or abandon.
  - **Stops and corrections** — Compare `in_loop` with `critical_threshold` (JSON fields `circuitBreaker.reviewRounds` and `circuitBreaker.maxReviewRounds`). Unresolved criticals trip the breaker at `--max-rounds` (default 3, range 1–5). When only majors block at the limit, stop for a human decision. To continue, explicitly raise `--max-rounds` to cover the next round. For a same-round correction, pass the current `--round` and keep the original reviewed inputs, mode and focus declaration. If inputs changed or cannot be verified, open a new full round within the limit. While majors still block, the stop and saved limit survive such corrections, even if the flag is omitted or raised.
  - **Other breakers and grants** — `--max-flips` trips at 2 by default and `--max-fix-induced-ratio` strictly above 0.5. Stop for the human on a trip. From the second lifetime event a pending escalation requires an unused grant for that event and station per new attempt. Replays consume none.
  - **Convergence**: Historical ratio (all non-dismissed findings, including resolved ones) and oscillation trials stay intact. Only their triggers are suppressed when the complete merged snapshot is all resolved, including an empty table, or all unresolved rows are known `minor`/`major` with explicit `round_activity=false`. Unknown unresolved severity or missing activity cannot establish inactive recovery; missing/unknown status remains unresolved. New findings, reopenings and severity increases keep the round active. This never exempts `persistent_test_failure`, the fresh-test gate or current-event admission: any required review grant must precede the accepted non-tripping attempt that resolves its pending review event; review grants never authorize verify, which retains its own gates.
  - **Round activity**: CLI-owned `round_activity="true|false"` requires a valid positive safe integer `round`; malformed explicit values refuse before writes. New rounds initialize it from merge activity. In the same round, true is sticky, false becomes true on activity, and absent legacy activity remains unknown unless activity makes it true; duplicate-id updates cannot erase intermediate activity. Unchanged advisory re-reports and prose/location edits alone are inactive. Matching artifact-only repair and current accepted replay reuse saved activity; metrics splices and receipt digests preserve it, while older accepted replay never replaces newer artifacts or metadata.

- **`prospec verify context --change <name>`**
  - **Purpose**: Project a deterministic verification context snapshot (`verify-context.json`) within the change directory without running test commands or modifying `metadata.yaml` / lifecycle status.
  - **Captured Facts**:
    - Change identity, scale, specification source/content/digest, and applicable REQ IDs (or proposal for `quick`).
    - Frozen baseline revision, digest, and scenarios (or explicit unavailable state), plus proposal mismatch disclosure.
    - Step 0 `test_attempt` ID, outcome, exit code and evidence freshness. In change mode, the context includes target scope and omits unobserved exit codes.
    - Repository code snapshot identity (`snapshot-v2`).
    - Canonical `context_id` (sha256 digest of canonical context payload; excludes volatile timestamps).
  - **Stability & Refusal**: Rechecks inputs during preparation; any concurrent file mutation or unstable input observations abort with zero writes.

- **`prospec verify record --dimension <name>=<result>... | --dimensions <file> [options]`**
  - **Release note (#517)** — `prospec check` still reports repository-wide Knowledge health. Verify now combines `related_modules` with modules archive derives from `delta-spec.md`. Staleness and missing READMEs still count for affected or uncertain modules. Provably unrelated gaps are advisories.
  - For standard/full changes with valid context and every requirement in a nonempty set adjudicated, capturing or amending the current baseline from `tasks` onward caps S at A without spending a WARN. Missing baselines and incomplete judgments still cost a warning. Actual WARN and FAIL verdicts still count.
  - The CLI, `verify.md` and `quality_log` disclose unrelated gaps and qualifying late capture separately as `advisories`. Explicit `--warning` entries still count. Do not resubmit advisories.
  - **Purpose**: Calculate verification grade (S/A/B/C/D), validate judgment context and evidence consistency, and record structured verification log.
  - **Key Details**:
    - Run from `implemented` or `verified`. Except for proven backfill, `review-provenance` must pass for this change.
    - Supply exactly `delta-spec-compliance`, `constitution` and `design`. Use `design=not-applicable` when appropriate. With repeated `--dimension` flags, pass `--graded-by fresh-subagent` or `--graded-by in-session`. With `--dimensions <file>`, set `graded_by` on each JSON array entry instead.
    - Before every other refusal it settles the verify delegations, whatever the input form (`--dimensions` file or `--dimension` flags): an unreceived or refused grader ticket refuses the run and writes nothing; its normal output always carries one delegation line.
    - **Constitution rule floors**: Each `constitution_rules[]` `WARN`/`FAIL` floors the aggregate constitution verdict, except a rule whose inventory severity is `MAY` — a MAY violation is an informational note that never affects the grade.
    - **Proven backfill debt**: With `scale: backfill` and `backfill-draft.md`, `constitution_rules[]` may add `applicability: pre-existing-code` only to raw `FAIL`/`WARN` rules with a non-empty `statement` identifying the existing code, why this backfill did not introduce it, and current artifact compliance. Claiming debt requires every current known rule exactly once; unknown, duplicate or missing rules refuse. Current-artifact or mixed-scope rules remain applicable. Only eligible debt-rule floors are informational; aggregate Constitution FAIL (including legacy flags), independent severity floors and actual tests FAIL remain grade-bearing. A run that test-provenance only exempts (absent or stale) records `tests: not-adjudicated`, never PASS. Raw rules, machine ledger and statements stay in `verify.md`; the CLI validates payload structure, not the historical truth of the judgment. Baseline gaps remain `not-adjudicated` and existing grade caps apply.
    - **Context & Per-REQ Verification**: When `--dimensions <file>` provides `context_id`, `items[]`, and `scenario_findings[]` for `delta-spec-compliance`:
      - `verify record` validates the saved `verify-context.json` against freshly reconstructed facts from `assessVerificationContext`, verifying that code snapshot, spec bytes, baseline revision, proposal, and test attempt identities match before the first write. Any mismatch refuses recording.
      - Each applicable requirement from the delta-spec is evaluated in `items[]`. Missing items are automatically backfilled as `not-adjudicated`.
      - **Result Floor & Reducer**: Any item or deviation finding `FAIL` yields aggregate `FAIL`; any `WARN` yields `WARN`; unadjudicated or missing items yield `not-adjudicated` (and cap grade below S); one dimension-level gap warning is charged against the Grade A budget regardless of the number of missing items.
      - **Legacy Inputs**: Payloads omitting `context_id` infer no per-REQ PASS credit; missing adjudication is disclosed, and explicit FAIL is retained.
    - An accepted S or A advances `implemented` to `verified`. A later B, C or D leaves `verified` in place but blocks archive until a new S or A.

- **`prospec learn upsert --lesson <file> [--today <date>]`**
  - **Purpose**: Idempotently upsert lessons into `_lessons-ledger.md`.
  - **Escaping**: inside a table cell `|` is written as `\|` and a newline is flattened to a space; identity is the ledger `key`, never the description text; the success output adds one line when at least one cell was escaped.
  - **Key Details**: Evaluates `freq ≥ 3 ∧ modules ≥ 2` promotion rule for playbook promotion and checks playbook TTL validity.

- **`prospec learn playbook --station <s> [--modules <m,…>] | --modules <m,…> | --id <PB-NNN>`**
  - **Purpose**: Plan and implement load station-selected playbook bodies at Startup Loading; `prospec-learn` still reads the full file.
  - **Key Details**: Station mode prints one catalog line per active entry — id, title, kind, modules (or `modules: undeclared`), TTL — and full text only for entries whose `Stations` line names the station or `all`. It recognizes SDD station names and Skill aliases. `--modules` only sorts module matches first within station mode; it never decides which bodies load. If no active entry declares `Stations`, station mode warns and falls back to legacy module selection. `--modules` alone retains legacy module selection and `relevance: module-match`; `--id` prints one entry and exits 1 on an unknown id. Retired entries never appear. An unknown declared station warns on stderr. An entry exceeding the 300-token advisory cap warns on stderr, with no stdout truncation. A missing `_playbook.md` prints one line and exits 0; an unreadable file or path outside the knowledge directory exits 1 naming the reason.
  - **Measured scope**: On this repository, actual CLI stdout across all 10 stations is 1,107–6,368 `estimateTokens` versus 8,965 for the full playbook, a 28%–88% reduction (revision `3ade165b` plus this working tree). The change's `playbook-measurements.md` records commands, each station's tokens and selected ids.

- **`prospec learn yield [--consecutive-zero <n>] [--min-invocations <n>] [--min-yield <ratio>] [--corpus <dir>] [--json]`**
  - **Purpose**: Calculate confirmed yield statistics per review lens and recommend retirements from archived reviews.
  - **Key Details**: Known canonical IDs and explicit aliases share statistics; unknown or mixed labels retain custom grouping. Each change counts once per invoked lens; confirmed findings are counted individually. Rows-only proxy evidence and insufficient declared runs stay `keep`. With enough declared runs, zero yield or low yield sends must-run correctness, security and spec-architecture to `review` of criteria, execution and attribution; retirement requires an explicit must-run policy change. Conditional/custom lenses retain zero-yield `retire` before low-yield `review`. Archive bytes and finding identities are unchanged. A hand-edited, malformed repro cell reads as absent rather than aborting the scan.

- **`prospec validate <kind> [target] [--change <name>]`**
  - **Purpose**: Machine validation of artifact structural integrity (`proposal`, `slug`, `promote-scaffold`, `backfill-draft`, `module-readme`, `candidates`). `module-readme` validates a module's README against its canonical Markdown convention. `candidates` validates a change's `candidates/option-*.json` and `decision.json` against their schemas and prints a metrics table (`direction_violations` against the module map's `depends_on`, `touched_modules`, `estimated_lines`, `unknown_references`). Exits 1 on failure.

> [!IMPORTANT]
> **Deterministic Execution Layer**: These change management commands serve as the deterministic core of the workflow (issue #107). Skills (`prospec-new-story`, `prospec-ff`, etc.) delegate every scaffold, status transition, and audit record to the CLI rather than authoring raw bookkeeping artifacts. If the CLI binary is missing or below the version probe threshold, the Skill halts (STOP). All commands can also be run manually or scripted in CI/CD.

### MCP Server

A **read-only**, stdio MCP server that exposes the project's truth — architecture, specs, dependency direction, promoted playbook, and knowledge freshness — to any MCP-capable agent, even one without Prospec Skills installed.

| Command | Description |
|---------|-------------|
| `prospec mcp serve [--cwd <path>]` | Start a **read-only** MCP server on stdio — any MCP-capable agent (even one without Prospec Skills installed) can query the project's architecture truth, spec truth, dependency direction, promoted playbook, and knowledge freshness. `--cwd` pins the project root so one agent can run several project servers regardless of where it was launched |

**Resources** (re-read from disk on every request — clients always see current file state):

| URI | Content |
|-----|---------|
| `knowledge://index` | AI Knowledge module index (`prospec/index.md`) |
| `knowledge://module/{name}` | One module's Recipe-First README plus each sub-module linked from its `## Sub-Modules` section (the whole L2 module knowledge) |
| `knowledge://module-map` | Module boundaries + `depends_on` (`module-map.yaml`) |
| `knowledge://feature-map` | feature → module index + REQ prefixes (`feature-map.yaml`) |
| `knowledge://playbook` | Human-approved team lessons (`_playbook.md`) |
| `knowledge://health` | Per-module staleness + coverage — same pure function as `prospec check` |
| `spec://product` | Product spec — PRD entry point + feature map (`product.md`) |
| `spec://feature/{name}` | Feature specs (REQ source of truth); archived specs are excluded by the same rule `prospec check` uses |

**Tools**: `search_modules` (which module owns a concept — normalized term-OR match over the curated
index columns, so `drift checker` finds `drift-checker`), `get_dependency_direction` (may `from`
import `to`? — answered from module-map `depends_on`, or the Constitution chain when no map exists;
the answer states which source it used), and `get_spec_requirements` (quote just the requirements a
change touches, by REQ id or story, instead of reading a whole Feature Spec — the same narrow read
`prospec spec show` serves; a parameterized query is a tool because a resource template cannot carry
an optional one, and it refuses a call with no selector rather than answering with an empty set).

**Registering** — point your agent's MCP config at `prospec mcp serve --cwd <project-root>`. `--cwd`
pins the project so the server resolves its `.prospec.yaml` no matter where the agent was launched —
which also lets one agent register several projects at once. Assumes the recommended global install
(`prospec` on PATH).

Claude Code:

```bash
claude mcp add project-name -- prospec mcp serve --cwd /path/to/project
```

Other agents, Copilot and Codex included, take the same command in their own MCP config file; in a JSON MCP config it looks like this:

```json
{
  "mcpServers": {
    "project-name": {
      "command": "prospec",
      "args": ["mcp", "serve", "--cwd", "/path/to/project"]
    }
  }
}
```

To serve several projects from any directory, register one entry per project — each with a unique
name and its own `--cwd` (Claude Code: add `-s user` so it's available everywhere):

```bash
claude mcp add -s user prospec-a -- prospec mcp serve --cwd /path/to/A
claude mcp add -s user prospec-b -- prospec mcp serve --cwd /path/to/B
```

Pinned prospec as a devDependency rather than installed globally? Route through `npx`: prefix the
Claude Code command (`… -- npx prospec mcp serve --cwd /path/to/project`), or in JSON set
`"command": "npx"` with `"prospec"` as the first arg (`["prospec", "mcp", "serve", "--cwd", "/path/to/project"]`).

Honest boundaries: the server is read-only (no tool or resource can modify files; knowledge freshness records the work tree into temporary index copies outside the project, and git runs the project's clean filters and `hook.<name>` hooks while doing so), serves one project
per process (the root given by `--cwd`), and is a pure add-on — no Skill or CLI command depends on it,
so everything works unchanged when it is not running. Transport is stdio only; HTTP/SSE is
deliberately not included in this version.

### Drift Check (CI Gate)

| Command | Description |
|---------|-------------|
| `prospec check [--json] [--strict]` | Zero-LLM deterministic check: verify specs, code, dependencies, and knowledge integrity |
| `prospec check --record-tests [options]` | Run test suite and record command, exit code, and digest into `metadata.yaml`; `--scoped` runs `test_evidence.scoped_command` instead (accepted by review merge only) |
| `prospec check --record-review [options]` | Record code digest and `delta-spec.md` fingerprint as review baseline |
| `prospec exclusive -- <command> [args…]` | Run one command under the repository test queue turn that `--record-tests` also takes; exits with the command's exit code |
| `prospec check --init-ci` | Scaffold hardened GitHub Actions CI workflows (`.github/workflows/prospec-check.yml` + `.github/workflows/prospec-check-comment.yml`) |
| `prospec check --auto-draft [--auto-draft-dry-run]` | After reporting, scaffold a fix change per finding group (never overwrites; a drafting failure never changes the check's own exit code, but combining the flag with a non-check mode is refused up front) |

#### Drift Check Commands Breakdown

- **`prospec check [--json] [--strict]`**
  - **Purpose**: Zero-token machine verification of reference integrity and architectural boundaries across spec ↔ code ↔ knowledge.
  - **Audit Dimensions**:
    - **Specs & Links**: Dangling REQ references, REQ id uniqueness across Feature Specs (`req-id-uniqueness`, FAIL), broken Markdown links, Feature Spec frontmatter count reconciliation (`story_count`/`req_count`).
    - **Architecture & Dependencies**: Import directions enforced by `module-map.yaml`, REQ-prefix legality (WARN), feature→module boundaries (FAIL).
    - **Knowledge Health**: Module freshness (recorded `source_digest` vs the current source, WARN), token and line size budgets (`knowledge-size`, WARN; FAIL for a growing over-budget L1/L2 file when `knowledge.size_ratchet` is set), README declared resource counts (WARN), refused module paths, `knowledge.generated_artifacts` patterns and top-level `exclude` entries (`unsupported-module-path`, WARN). Config entries are checked even without a readable module map.
    - **Review & Test Provenance**:
      - `review-provenance`: Implemented or verified changes must have a recorded review matching the current code.
      - `test-provenance`: Changes must have a recorded current, passing (green) test run.
      - `delta-spec-provenance`: Change's `delta-spec.md` fingerprint must match the recorded review baseline.
      - `delta-spec-landing-fidelity`: A MODIFIED delta-spec `**Spec:**` landing block must not drop an authored trust-zone `WHEN/THEN` bullet without declaring it under `**Dropped:**` (FAIL) — surfaces the loss at every check, sharing the archive write path's comparison, not only at archive after the commit. A MODIFIED `**Spec:**` label whose block holds no content (for example, a pasted REQ heading) also fails, and archive refuses that REQ.
    - **Governance**: RFC-2119 tags on Constitution principles (WARN), artifact language consistency (`artifact-language`, WARN), justification comments on budget overrides and shipped budget keys that bind nothing (`unjustified-budget-override`, WARN), canonical doc drift (`canonical-doc-drift`, WARN), Constitution Language Policy vs. resolved language scope (`language-policy-drift`, WARN).
    - **Skill Deployment**: `skill-reference-map` (FAIL) compares every configured host's deployed skills against the station reference registry — a load point that no longer cites its reference, a registered reference that was never deployed, and a deployed reference no load point claims. A missing configured host directory also fails. The remedy is `prospec agent sync` from a prospec version matching the deployment. No configured agent, or an unreadable host root without another proven failure, yields skipped with a reason; a readable host cannot certify an unreadable one, and known failures retain FAIL.
  - **Execution & Exit Codes**:
    - `--json`: Outputs machine-readable `prospec-report.json`.
    - `--strict`: Exits 1 on any FAIL (WARN and SKIPPED never affect exit codes). `--auto-draft` cannot change this: drafting runs after the report is written and a drafting failure is reported, never thrown.
    - `--auto-draft` is REFUSED (exit 1, nothing written) alongside `--init-ci` / `--record-review` / `--record-tests`, which all return before any drift check runs, and `--auto-draft-dry-run` is refused without `--auto-draft` — a flag that cannot be honoured is rejected rather than silently ignored.
    - Unavailable inputs degrade to `skipped` with explicit reasons, never fabricating a PASS; known missing required deployment files remain FAIL.

- **`prospec change auto-draft [--from-report [file]] [--target <name>] [--reason <text>] [--check <id>] [--scale <scale>] [--issue <ref>] [--dry-run]`**
  - **Purpose**: Turn drift findings into change scaffolds so an agent can start fixing without transcribing the report. Also available as `prospec check --auto-draft`, which drafts from the run it just reported.
  - **Grouping**: One change per `<target>:<check>` pair, named `fix-<target>-<check>` — with a short stable suffix when the target does not survive slugging unchanged, so two different targets can never land on one directory. The target comes from `module-map.yaml` attribution and the configured `paths.base_dir` — never a guessed path shape. A finding under a feature spec groups under that feature's name; one that maps to neither a module nor a feature groups under `general`. Only a name `module-map.yaml` declares is written to `related_modules` — a feature name and `general` are subjects, not modules.
  - **Scope**: Auto-draft and the `status` count exclude `headroom` findings, findings under `.prospec/`, and unresolved ratchet findings with `ratchet_unresolvable.cause` of `history` or `environment`. Ratchet failures stay in the drift report and still fail `check --strict`. Findings with `config`, `ref`, or no structured cause follow the other draftability rules.
  - **Unattributed groups**: A group without module attribution is `failed`, leaves no scaffold, and reports how to determine scope and create explicitly. Known groups continue with explicit module lists; the original report and check verdict remain available.
  - **Safety**: Creation goes through the same service as `prospec change story`, so an existing change directory is skipped, never overwritten, and a run is idempotent. `--dry-run` reports what would be drafted and writes nothing at all (on `check` the flag is `--auto-draft-dry-run`, because `check`'s other writes are unaffected by it).
  - **Requires**: exactly one drift source. With none of `--from-report` / `--target` / `--reason` / `--check`, the command exits non-zero rather than reporting a clean verdict; combining a report source with an explicit target is refused rather than silently dropping one.

- **`prospec check --record-tests [--change <name>]`**
  - **Purpose**: Runs project test suite and records `{command, exit_code, digest, date}` in change's `metadata.yaml`.
  - **Key Details**:
    - Serves as the objective oracle for `prospec-verify` test dimension, preventing agent hallucination.
    - Executed via argv directly without shell; degrades to `skipped` when unable to execute honestly.
    - Takes the repository [test queue](#test-queue) turn first: when the turn is not granted in time it exits 75, runs nothing and writes nothing.
    - Previously recorded non-zero exit codes remain FAIL even if command subsequently becomes unresolvable.
    - A git submodule is fingerprinted by the working-tree content of its own git index members, not by its commit pin. Ordinary untracked test/build output does not change membership until staged there with `git add`; changes to indexed output still change the fingerprint. A sparse or unmerged entry inside a submodule makes the inputs unprovable.
    - Metadata publication failure (`METADATA_WRITE_FAILED`) exits non-zero; with `--json`, this new typed error uses structured stderr and `error.publication.metadata` reports actual `metadata_published` and target/claim paths. Already-published attempt/provenance facts remain recorded, including after cleanup failure. The test process's exit code is separate from recording failure. Normal report JSON and legacy superseded/validation `recorded: false` results keep their existing behavior.

- **`prospec check --record-review [--change <name>]`**
  - Requires `implemented` or `verified`, no pending escalation and a PASS from the latest accepted `prospec review merge` matching `review.md`, code and `delta-spec.md`. Repeat review and merge if a legacy receipt lacks proof. Use `--graded-by fresh-subagent` or `--graded-by in-session` to record the reviewer's actual context.
  - **Purpose**: Records code digest and `delta-spec.md` fingerprint to satisfy `review-provenance` and `delta-spec-provenance`.
  - **Publication failure**: `METADATA_WRITE_FAILED` exits non-zero; with `--json`, this new typed error uses structured stderr and reports actual `metadata_published` and target/claim paths. A published baseline remains recorded after cleanup failure. Normal report JSON and legacy `recorded: false` or other error behavior remain unchanged.

- **Explicit `related_modules` (breaking)**: Creation no longer infers modules from keywords: use `prospec change story <name> --related-module <module>` (repeatable), or `prospec change story <name> --no-related-modules` after judging none apply. Omitted creation scope refuses without artifacts. Legacy absent scope stays readable but now halts knowledge-sync with `KNOWLEDGE_INPUT_INVALID`; migrate with `prospec change related-modules <modules...> --change <name>` or `prospec change related-modules --change <name> --no-related-modules`. `[]` means declared none, not unknown. Unattributed `auto-draft` groups now fail without scaffolding; determine scope and create explicitly. Freeze/amend inputs and independent REQ classification remain separate.

- **Removed flags (breaking)**: `prospec check --escaped-defects`, `prospec review merge --spend` / `--budget`, `prospec verify record --spend` and `prospec change story --introduced-by` no longer exist — each is refused as an unknown option (exit 1, nothing written), so drop them from any wrapper script. Existing records still read: a `metadata.yaml` carrying `introduced_by` or `dimensions[].spend` validates unchanged, and a `review.md` metrics comment carrying `spend_before` / `round_spend` / `cumulative_spend` parses with those attributes ignored and not written back on the next merge. An `escaped-defect-report.json` is an ordinary review/test input only when it is in the git index: indexed content changes require real revalidation, while an untracked copy need not be deleted or ignored.

- **`prospec check --init-ci`**
  - **Purpose**: Scaffolds a supply-chain-hardened GitHub Actions CI gate (`.github/workflows/prospec-check.yml`) and the workflow that posts its report as a sticky PR comment, both with SHA pinning and least privilege.
  - **PR comments**: `prospec-check.yml` runs read-only and uploads the report with the pull request number; `.github/workflows/prospec-check-comment.yml` posts the sticky comment on `workflow_run`, so pull requests from forks get it too. It never checks out pull request code, and comments only when the pull request's head is the commit the check ran on.
  - **Existing files**: Neither file is overwritten. When `prospec-check.yml` already exists, the comment workflow is not added either; to switch to the comment workflow, delete `prospec-check.yml` and rerun.

#### Review and test evidence

Evidence connects a recorded review or test result to the repository contents it checked, so Prospec can tell whether an earlier PASS still applies.

- Finish Knowledge, factual-count and generated-asset sync before the final review → tests → verify sequence.
- Staging, committing or amending preserves evidence when scope and effective inputs remain provably unchanged. Revalidate after changes to scope or to any input it covers.
- A passing test record requires exit code 0 and provably equal input snapshots before and after execution. A running or uncertified latest attempt cannot reuse an old PASS; a known failure remains until a stable successful run.
- Legacy records remain readable. Missing or unrecognized identities require a real review or test run, as applicable.
- Verify/archive assess current inputs and workflow facts, then recheck before writing; archive dry-run uses the same refusal conditions. A saved report alone does not authorize the operation.

Review evidence, and test evidence that keeps Knowledge among its inputs, uses the `snapshot-v2` / `repository-inputs-v2` format; see the [input snapshot specification](../../prospec/specs/features/drift-detection/us-5.md) for the precise scope and supported file types. Members come from the git index and contents from the working tree; unsupported or unreadable inputs remain unprovable. An indexed file replaced by an ordinary directory is treated as deleted after Git confirms the deletion, including inside a submodule; its untracked children do not become members. Replacement nested checkouts remain unprovable, and symlink targets still require their content to be represented. The before/after checks cannot detect every transient change-and-restore, or changes to dependencies, external services and toolchains outside repository inputs.

Stage intended new files with `git add` before Knowledge freshness stamps or recording review/test evidence, including new files produced by final synchronization. Working-tree edits and deletions of indexed files need no staging. Recording evidence leaves the index and ignore files alone. No ignore rule is needed for ordinary untracked files. `knowledge.generated_artifacts` grants no evidence exemption. Untracked files remain outside the evidence until added to the index. Inside a submodule, add intended files to its own index. A provable digest mismatch carries this membership reminder and `git status --porcelain --untracked-files=all` to inspect changes (run inside a submodule for its own files), before its revalidation remedy. Tests still execute against the working tree: an unstaged new file can affect results while evidence remains current if that file is never added. Pre-merge CI validates the final committed tree; evidence does not replace it.

Under repository scope, unless `test_evidence.exclude_knowledge` is `false`, tests use `test-inputs-v1` / `repository-inputs-without-knowledge-v1` with `test_policy: {version: 1, excluded_path: <project-relative path>}` on both attempt and provenance, and review still covers Knowledge. For the path restrictions and when to set `false`, see the [Configuration Reference](./configuration.md#test-evidence).

Alternatively, `test_evidence.scope: change` requires full Git history, a direct full branch ref as `base`, explicit `related_modules` and a full-suite command. List any shared inputs under `dependencies`. All changes in a worktree share the diff from the unique merge base of `HEAD` and `base` to the working tree. Prospec adds the target's module paths and dependency files. A mainline merge affecting only inputs outside this selection can preserve compatible review and certified full-suite results. Undeclared inputs outside the selection may affect results. Run full pre-merge CI independently.

Review uses `change-review-v1` and tests use `change-test-v1`. Both use `change-inputs-v1` with a `scope_digest` identifying the selection. Tests carry policy version 2. In this mode `status`, `verify` and `archive` (including previews) distinguish the configured scope from the recorded review and test scopes and flag missing or unsupported records. Status labels alone establish no freshness. Revalidate when scope, configuration bytes or selected inputs change. A changed resolved command also requires a new test run. The grading context always covers the full repository. After a snapshot change, repeat `prospec verify context --change <name>` even if tests remain reusable.

Under change scope, unless `test_evidence.reuse_after_merge: false` is set before recording evidence, named archive can use `--merged <name>=<full-oid>` to compare the original nonempty diff. The two-parent merge must be on the first-parent histories of both `base` and `HEAD`. The feature and landed diff paths must each match the record. Prospec recomputes the selection and inputs at the second parent, merge result and current working tree, including any new working diff. Unrelated committed changes outside the selection can preserve evidence. Missing proof, unprovable squash or rebase history, any gitlink in the historical project, a selected symlink, automatic CRLF conversion or a checkout conversion attribute (including external rules), ambiguous file spelling, unavailable attribute files or changed inputs leave ordinary checks in force for the affected kind. If still blocked, repeat review or the full suite as directed.

Under either scope, `prospec check --record-tests --scoped` runs `test_evidence.scoped_command` instead of the full suite, through the same queue, and records `tier: scoped` on the attempt and on any provenance it writes. Without the key it records nothing, and `--scoped` without `--record-tests` is refused. Only `review merge` accepts scoped evidence — it prints a line saying a full run is still required, and when it refuses with the key set, its remediation names both the scoped and the full command. `implemented`, `test-provenance` and verify refuse scoped evidence, and `prospec status` shows a `tests:` line while a change's latest evidence is scoped.

Under repository scope with `exclude_knowledge: false`, unless `test_evidence.reuse_full_run` is `false`, the gate certifies only a full run of the same change with unchanged inputs (Knowledge included) and command, reporting `reuse: "full-run"`. Knowledge exclusion reports `excluded_path` instead. Change scope uses policy version 2 whatever `reuse_full_run` is set to.

Review, `implemented`, `test-provenance` and verify share the same test gate. Certified reuse preserves the original attempt ID, date, command and exit code and reports its policy/reason. Where one of these policies can certify reuse, verify's Step 0 reads a fresh `prospec check --json` report and requires the target in `test-provenance`'s `subjects` plus `test_evidence[<name>]`; skipped/exempt or absent evidence does not qualify. Explicit `--record-tests` never reuses certified evidence; when the [test queue](#test-queue) is busy it runs nothing. A newer failed or unfinished attempt cannot revive an older PASS. Knowledge checks, document review and project-defined pre-merge CI still apply.

#### Test queue

Full-suite runs of one repository run one at a time, across all its worktrees, in ticket order. `prospec check --record-tests` takes a turn before it writes anything. `prospec exclusive -- <command> [args…]` takes the same turn for a full-suite run made outside the workflow, such as a pre-commit CI-parity run: it runs the command without a shell and exits with the command's exit code. As for the [test command](./configuration.md), a Windows `.cmd` or `.bat` shim such as `pnpm` is refused; pass a shell-free invocation. Running named test files needs no turn.

- **Waiting and busy.** An entry waits up to `tech_stack.test_queue_wait_ms`, printing one line on stderr that names the ticket holding the turn. If the turn is not granted in time the entry exits **75** and runs nothing; `--record-tests` leaves `metadata.yaml` untouched, so a busy result is never a failed attempt. The output gives the ticket number and how many tickets are ahead. Re-running the same command within `tech_stack.test_queue_lease_ms` keeps that ticket; a ticket whose lease expired rejoins at the tail. Do not run the test command directly instead. `prospec exclusive` shares its exit codes with the wrapped command, so a command that itself exits 75 is told apart from busy by the output. A project with no resolvable test command also waits for its turn before reporting that.
- **Where the queue lives.** `<git-common-dir>/prospec/test-queue/`, which every worktree of the repository resolves to the same directory. If it cannot be read or written — under a sandbox that protects the git directory, for example — the entry refuses and names the path instead of running unqueued. Removing the directory by hand resets the queue; do so only while no test run of the repository is in progress. Worktrees running different prospec versions share this state: a version that does not recognise it refuses, and a version that predates the queue does not queue.
- **Interrupted runs.** The command runs in its own process group. On its timeout, and when prospec receives SIGINT, SIGTERM or SIGHUP, the whole group is killed and the turn is released, and `--record-tests` records a non-passing attempt. After a signal the entry exits 128 plus the signal number; after a timeout `prospec exclusive` exits 1 and `--record-tests` exits 0, as for any run it recorded. If prospec is killed with no chance to react — including a host that kills only prospec's own process group — the command keeps running and keeps the turn, and later entries report busy and say that the holder is no longer running. The turn is released when the command ends, or after its deadline (the run's timeout plus one minute), when the next entry kills what is left of it. The time an abandoned turn stays held therefore grows with `tech_stack.test_timeout_ms`.
- **Limits.** A process is identified by its pid plus the start time `ps` reports, and another entry kills only a command whose identity matches. On Windows, and wherever `ps` cannot be run, there is no start time: a leftover command past its deadline is not killed — its ticket is removed and it may overlap the next run. On Windows, descendants that outlive the command are not tracked either. On every platform, a process that starts its own session or process group, and group members that outlive the command itself, are not killed by another entry. A ticket belongs to the host named by its hostname: one written under another hostname is never removed automatically, and callers that share a hostname but not a process namespace, such as containers sharing the repository, can misjudge each other's holder. The command is not in the terminal's foreground process group, so Ctrl-C reaches it only through prospec.

#### Check results and verification decisions

`prospec check` reports structural findings. Semantic spec and code consistency remains a review task and appears as `not-checked`. At verification, `prospec verify record` recomputes drift from current inputs. A saved `prospec-report.json` is informational.

The CLI determines task completion, Knowledge and test results. For a machine dimension, a skipped or unprovable check counts as `not-adjudicated`, which consumes the warning budget and rules out S. If the CLI itself cannot run, verification stops. Reviewers judge delta-spec compliance, Constitution violations and design conformance against the available evidence. Any `in-session` judgment caps the grade at A.

#### Tuning the `knowledge-size` budgets

`knowledge-size` reports over-budget files as WARN without affecting the `--strict` exit code. With `knowledge.size_ratchet` set, an over-budget L1/L2 file that grew past its merge-base size, or that is absent at the merge-base, is a FAIL, so `--strict` exits non-zero; line endings never count as growth. See the [Configuration Reference](./configuration.md#knowledge-budgets) for per-surface defaults, `knowledge.token_budget` fields, the ratchet's git-history requirements, fixed skill/reference budgets and remedies for over-budget files.

<details>
<summary>Mutation testing (on-demand audit — NOT a gate)</summary>

| Command | Description |
|---------|-------------|
| `pnpm mutate <path>` | On-demand deep audit: run Stryker mutation testing and report mutation score and surviving mutants |

#### Mutation Testing Breakdown

- **`pnpm mutate <path>`**
  - **Purpose**: On-demand deep audit evaluating test suite effectiveness against subtle code mutations (not a CI gate).
  - **Characteristics & Cost**:
    - Execution cost is the product of static module-level mutants and the size of the dependent test suite.
    - `--ignoreStatic` provides substantial speedups for fast iteration but skips testing module-level constants.
    - Surviving mutants highlight potential test blind spots for human inspection.

</details>

---

## Configuration

For `.prospec.yaml` fields, types, defaults and constraints, see the [Configuration Reference](./configuration.md).

## Architecture

Prospec uses **Pragmatic Layered Architecture** for CLI development best practices, with dependencies pointing one way — `cli → services → lib → types` — and Handlebars templates alongside:

```
src/
├── cli/          — Commander.js commands + formatters
├── services/     — Business logic (38 services)
├── lib/          — Pure utility functions (config, fs, logger, etc.)
├── types/        — Zod schemas + TypeScript types
└── templates/    — Handlebars templates (80 .hbs files)
    └── skills/   — 16 Skill templates + 28 reference templates
```

### Tech Stack

- **CLI Framework**: Commander.js 14 + @inquirer/prompts 8
- **Validation**: Zod 4
- **Templating**: Handlebars 4.7
- **File Scanning**: fast-glob 3.3
- **YAML**: eemeli/yaml 2.x (preserves comments)
- **Testing**: Vitest 4.0 + memfs
- **TypeScript**: 5.9

---

## Proposal premise validation

`prospec validate proposal <change> [--json]` uses the change metadata, not an arbitrary artifact path. Results include ready/blocked/legacy/exempt, findings, remedy and the structural-validation limitation; blocked exits 1. New standard/full changes require problem, original source/reference, evidence/result, withdrawal and verification; reproduction also requires steps/expected/actual. An AI origin remains ai-proposed after verification. Quick/backfill are exempt; absent version is legacy, while missing metadata or unknown versions refuse. The CLI contacts no tracker, authenticates no evidence, and executes no reproduction steps.

Status routes PREMISE_INCOMPLETE to explore; explore writes no artifacts and new-story updates the same proposal preserving status/scenarios. Plan/tasks, forward status, verify record, archive (including dry-run), and post-story promotion to standard/full share admission before the first write. Existing baseline, tests, sign-off and escalation gates remain applicable.
