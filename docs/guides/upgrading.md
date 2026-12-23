# Upgrading Prospec
[繁體中文](./upgrading.zh-TW.md) • [Documentation](../README.md)

Update the CLI before updating a project. Follow [the installation instructions](../getting-started.md#1-install) for Windows, manual downloads or a pinned project dependency. On macOS or Linux x64, install the latest release with the following command.

```bash
curl -fsSL https://raw.githubusercontent.com/benwu95/prospec/main/install.sh | bash
```

Check `prospec --version` in your agent’s shell, then run both steps from the directory containing `.prospec.yaml`.

```bash
prospec upgrade                  # Step 1: CLI (zero-LLM) syncs infrastructure and audits docs inventory
```

```text
🤖 Run inside your AI Agent chat:
prospec-upgrade                 # Step 2: AI agent migrates drifted doc formats, enriches scaffolds, and localizes triggers (asks per change)
```

## Step 1: `prospec upgrade` (CLI Deterministic Pass)
- **Version Tracking**: Merges the running prospec version into `.prospec.yaml` `version` in place, preserving existing comments and formatting.
- **Agent & Template Sync**: Re-runs `agent sync` to align all agent configurations and Skills with latest bundled templates.
- **Scanner Refresh**: Attempts to regenerate `ai-knowledge/raw-scan.md`. A scan failure leaves the version update and agent sync in place.
- **Backfill Missing Docs**: Creates newly introduced init files using baseline templates (skip-if-exists; never overwrites or mutates existing files).
- **Migration Report**: Outputs version deltas, a docs inventory listing present/missing files, and any skill trigger gaps.

## Step 2: `prospec-upgrade` (AI Agent Judgment Pass)
- **Format Migration**: Compares existing files against the latest templates and proposes formatting upgrades, **asking for explicit confirmation per file** (never overwrites authored prose).
- **Scaffold Enrichment**: Populates newly backfilled baseline docs with real project context (e.g. `index.md` module table).
- **Trigger localization** — For non-English projects missing triggers, the Skill proposes translations for missing `skill_triggers` and `skill_exclusions` entries and writes them only after approval. It re-runs `prospec agent sync` after changes.

> [!TIP]
> - **Legacy File Cleanup**: If upgrading from an older pre-1.0 Prospec layout, remove the now-unused legacy files and directories after re-syncing: `GEMINI.md`, `.gemini/skills/`, `.codex/skills/`, `.github/copilot-instructions.md`, and `.github/instructions/`.
> - **Configuration Version & Triggers**: `.prospec.yaml` `version` tracks the prospec version the project last upgraded to. To localize missing entries manually, save the output of `prospec agent triggers`, translate the values, run `prospec agent triggers --write <file>`, then run `prospec agent sync`.

## Upgrade to 2.15.0

Update the binary before running `prospec upgrade`. Three `test_evidence` defaults change, and the new binary applies them to every project that leaves the keys unset.

**Behavior change.** Under repository scope, test evidence now leaves Knowledge out unless `exclude_knowledge` is `false`, so a Knowledge-only edit no longer requires a new full run. If your tests read Knowledge, add this to `.prospec.yaml` before recording evidence:

```yaml
test_evidence:
  exclude_knowledge: false
```

With that setting, verify cites this change's certified full run while the inputs and command are unchanged; set `reuse_full_run: false` to re-run every time. Under change scope, new records carry what named archive needs for `--merged` unless `reuse_after_merge` is `false`.

Test evidence recorded before the upgrade needs one new run. Any edit to `.prospec.yaml` makes it stale, including the version that `prospec upgrade` writes. Under repository scope with `exclude_knowledge` unset it is also refused as incompatible. Run `prospec check --record-tests --change <name>` once for each in-progress change. These settings do not change which tests run and do not replace pre-merge CI. See [Test evidence](../reference/configuration.md#test-evidence).

Run `prospec status` and `prospec check --strict` after upgrading.

## Upgrade to 2.14.1

Update the CLI to 2.14.1 or later before running `prospec upgrade`. The synced Skills use `--from-backfill-draft` to promote a reviewed draft in its original directory. No configuration change is required.

Run `prospec status` to find pending drafts. Review the existing draft and confirm the feature slug before promotion. If promotion stopped partway through, follow the reported next step to complete the missing content. See the [Backfill guide](./backfill.md).

## Upgrade to 2.14.0

Update the binary before running `prospec upgrade`. The synced Skills require CLI 2.14.0 or later for plan direction and batch archive previews. No configuration change is required.

**Compatibility change.** When a plan pause applies, `change tasks` and `change status tasks` now check direction approval and verification. A valid existing version signature still counts. Otherwise follow `prospec status`, approve the direction via `change direction` and verify the selected plan. Adapt scripts that previously submitted an audit first or advanced directly.

Run `prospec status` to resume active changes. By default, each full plan or tasks audit allows one automatic confirmation. If mandatory corrections remain at the limit, resolve them with the developer before submitting another report. Only review merge accepts scoped tests. Keep the full suite for implementation completion and verification.

Before archiving, replace symlinks to `metadata.yaml`, `proposal.md`, `delta-spec.md` or `tasks.md` with regular files. Preview verified changes with `prospec archive --pending --dry-run`. Run `prospec check --strict` after upgrading.

## Upgrade to 2.13.0

Update the binary before running `prospec upgrade`. The synced Skills require CLI 2.13.0 or later to record scoped plan confirmations. No configuration change is required.

For an in-progress change, run `prospec status` and follow the reported next step. If a required plan or tasks verifier report is missing, run the corresponding Skill to record a PASS or WARN before advancing. This applies even when `workflow.pause_at` omits plan sign-off.

Check automation that records review or verification evidence. `prospec check --record-review` now requires the latest `prospec review merge` to have passed for the current inputs and `review.md`. If they changed, repeat review. Use `prospec verify record` to record a grade and reach `verified`. Resolve pending escalations and earn S or A after a lower grade before archiving, even with `--allow-incomplete`. Run `prospec check --strict` after upgrading.

## Upgrade to 2.12.0

Update the binary before running `prospec upgrade`: the synced Skills require CLI 2.12.0 or later for the repository test queue and `prospec exclusive`.

Full-suite test runs of one repository now take turns across all its worktrees. `prospec check --record-tests` waits for its turn, and the refreshed test-runner guidance has agents run any other full suite through `prospec exclusive -- <command>`. When the queue stays busy, the entry exits 75 without running anything or writing `metadata.yaml`; re-run the same command. Two optional keys tune the wait: `tech_stack.test_queue_wait_ms` (default 60 seconds) and `tech_stack.test_queue_lease_ms` (default 5 minutes). Worktrees still running an older CLI do not queue. See [Test queue](../reference/cli-reference.md#test-queue) for interrupted runs and platform limits.

`knowledge.size_ratchet` is a new opt-in setting. With `size_ratchet.base` set, for example to `origin/main`, an over-budget L1/L2 Knowledge file that grew past its merge-base size fails `knowledge-size`, so `prospec check --strict` exits non-zero. Projects that leave it unset see no change. The ratchet needs full git history, so check out with `fetch-depth: 0` in CI. See the [Configuration Reference](../reference/configuration.md#knowledge-budgets).

`prospec check --init-ci` now scaffolds two workflows: `prospec-check.yml` runs read-only and uploads the report, and `prospec-check-comment.yml` posts the sticky PR comment on `workflow_run`, so pull requests from forks receive it too. Existing files are never overwritten; to switch an already scaffolded project, delete `prospec-check.yml` and re-run `prospec check --init-ci`.

Run `prospec status` and `prospec check --strict` after upgrading.

## Upgrade to 2.11.0

Update the binary before running `prospec upgrade`: the synced Skills require CLI 2.11.0 or later for git-index evidence membership and the workflow without a design station.

**Breaking:** the design station is retired. The `prospec-design` skill, its Generate/Extract modes and platform adapters, `prospec validate design-spec`, the `DESIGN_REQUIRED` route code and the `design` station in `prospec status` routing are removed; `prospec agent sync` deletes the deployed `prospec-design` skill directory. A UI change now declares an optional `## Design Source` in its proposal (a design tool link, a component library, an AI design tool artifact, a prototype path or screenshots, or `none`); tasks add a visual regression test that the project's `test_command` runs, and verify's design dimension grades the implementation against that source. Remove `prospec-design` keys from `skill_triggers` / `skill_exclusions`, the unused `design:` block from `.prospec.yaml`, and `design` from any Constitution `stations:` list, playbook `**Stations**` line or `--station` argument. In-flight changes keep their files, but no station reads `design-spec.md`, `interaction-spec.md` or `## UI Scope` any more; move the design reference into `## Design Source`, and for a change that already has a `plan.md`, also record it in that plan's Technical Summary — at standard and full scale, tasks and implement read the Design Source from `plan.md`.

**Breaking:** `prospec measure`, its local-session report, offline report and context projection modes, and the repository's `measure:tokens` script are retired. Remove calls to these entry points from scripts and documentation. Existing reports and session logs are left untouched. Shared token estimation, workflow-evaluation cost accounting and the startup dependency guard (`scripts/measure-startup-modules.ts`) retain their existing behavior.

Complete-feature retirement keeps deprecated Feature Specs and retired REQ identities at their existing paths. After semantic graduation marks a feature `status: deprecated`, `prospec archive finalize` can derive zero counters from its complete body and refresh the product Feature Map. Other statuses retain positive-to-zero refusal. On a product-sync decline, apply the reported remedy and re-run finalize; existing curated feature-map entries remain protected by bootstrap no-clobber.

**Breaking:** Knowledge freshness digests and review/test evidence now take their members from the git index, matching raw scans, README skeletons and import scanning. File contents still come from the working tree: edits and deletions of indexed files affect freshness/evidence without staging, while ordinary untracked files do not participate until added with `git add`. This applies inside repository-subdirectory projects too; submodule evidence uses that submodule's own index and working-tree content. Delegation and work preservation retain their existing protection of non-ignored untracked files.

Stage intended new files before `prospec knowledge verify`, `prospec check --record-review` or `prospec check --record-tests`, including files introduced by final synchronization. Do not stage local scratch files merely to record evidence. Unchanged members and effective content preserve evidence across staging, commit and amend; staging a new member changes identity.

The `source-v1` and `snapshot-v2` versions remain unchanged. A prior module stamp or evidence record that included non-ignored untracked files can become stale once after upgrading; review the Knowledge and re-stamp it, or perform the appropriate real review/test validation and record it again. Otherwise-identical records made without those files remain current.

Tests still execute against the working tree. An unstaged new file can affect a test result while remaining outside evidence identity; if it is never added to the index, evidence can stay current despite that influence. Pre-merge CI supplies the final committed-tree validation. The stage prompts in implement, knowledge-update, review and verify reduce this gap but do not replace CI.

Raw scans and new-module README skeletons now list git index members. Run `git add` for new files before scanning or creating a skeleton; untracked and ignored files outside the index are not scanned. Tracked files in `build/`, `dist/`, dependency directories, dot directories and directories deeper than 10 levels can now appear, subject to sensitive-file and configured exclusions. Symlinks are not followed, and submodule gitlinks are not expanded. `knowledge init --depth` limits only the Directory Tree display, not the file list or module detection. If a skeleton reports no index members, add its files, delete the skeleton and re-run; a listing failure leaves Key Files empty with a warning, while raw-scan generation fails without writing its output.

**Breaking:** Top-level `exclude` entries now follow module-path rules instead of fast-glob rules. Without `*`, an entry is literal, including braces, leading `!`, extglob syntax, `?` and `[]`; a trailing `/` excludes a subtree, and `.` excludes everything. With `*`, the unchanged entry is matched by git `:(glob)`; leading `!` and extglob syntax have no fast-glob meaning. Globs containing braces, a `..` segment or an absolute root are refused and exclude nothing. Rewrite `**/name` as `**/name/**` to exclude that directory's contents at any depth, and expand brace alternatives into separate entries. Module and exclusion globs are listed separately, then excluded matches are subtracted. `unsupported-module-path` now also reports refused `exclude` entries and checks config entries even when the module map is absent or unreadable.

`import-direction` now selects source files from the drift inventory through the same file-selection rules. It no longer scans untracked or ignored files outside the index, can scan tracked dot-directory files and files deeper than 10 levels, and applies top-level `exclude` for the first time. Module globs use git `:(glob)` too: rewrite `**/seg` as `**/seg/**`; absolute-path globs are refused. Module attribution and import-specifier parsing retain their existing rules; the changed source set can change reported edges. The inventory's existing restrictions still apply: skip-worktree/sparse checkout, unmerged entries or filenames that cannot be decoded losslessly as UTF-8 make the import source unavailable and the check skipped. Direct index listing for raw scans and skeletons instead omits undecodable filenames and deduplicates unmerged paths; it still requires an ordinary file in the working tree.

**Breaking:** The `prospec` CLI now requires git. Every command except `--version`, `--help`, `help`, `print-template` and `config` checks, before it runs, that the project directory (the `--cwd` target when one is given) is inside a git work tree; a repository subdirectory counts. Otherwise it exits 1 without writing anything, and the message names the cause:

- *git was not found on PATH* — install git.
- *… is not inside a git work tree* — run `git init` in the project root, or fix the error git reported (for example a `safe.directory` refusal).
- *git cannot run* — repair the git installation until `git --version` succeeds.

A directory without `.prospec.yaml` still reports the missing config first.

**Breaking:** `paths.base_dir` is now confined to the project-local artifact directory, and `knowledge.base_path` is no longer configurable: the Knowledge directory is always `{paths.base_dir}/ai-knowledge`. Commands that read `.prospec.yaml` stop with a `Config validation failed` error naming the field when:

- `paths.base_dir` is not a single directory name beside `.prospec.yaml` — for example `.`, `..`, `../shared`, `docs/prospec`, `prospec/` or an absolute path;
- `knowledge.base_path` is set to anything other than `{paths.base_dir}/ai-knowledge` — for example `prospec/kb` or `docs/kb`;
- `paths.base_dir`, `{paths.base_dir}/specs` or `{paths.base_dir}/ai-knowledge` is a symlink or a regular file.

`prospec status` is the exception: it still lists the changes and their next step, without the configured paths. `prospec upgrade` handles `knowledge.base_path` itself, as step 3 describes. `prospec upgrade` refuses before writing anything, so fix the configuration first:

1. Move the artifact directory to one top-level folder beside `.prospec.yaml` (for example `git mv docs/prospec prospec`) and set `paths.base_dir` to its name.
2. Replace a symlinked directory with the real directory it points to.
3. Run `prospec upgrade`. When `knowledge.base_path` names another directory, it stops before writing anything and prints the steps: move the Knowledge files into `{paths.base_dir}/ai-knowledge` (merge when it already exists; skip when the two are the same directory or the old path no longer exists) and delete `knowledge.base_path`. A value equal to `{paths.base_dir}/ai-knowledge` is still accepted, so configs written by earlier `prospec init` keep working, and the upgrade report suggests deleting it.
4. Run `prospec upgrade` again after those steps; its agent sync rewrites the generated entry files with the new paths.

`prospec init` re-asks for the artifacts directory until the answer is a single directory name, and no longer writes `knowledge.base_path`.

Module paths in `module-map.yaml` now reach git through one rule. A path without `*` is a literal path; one that resolves to the project root (`.`, `./`, `src/..`) covers the whole project, so a whole-project module can be stamped with `prospec knowledge verify`. A path with `*` is a glob git matches with `:(glob)`: `*` stays within one directory and `**/` also matches at the top level.

**Breaking:** A glob whose coverage changes reads stale once. That is a single `*` above deeper files — `dir/*.ts`, or a root `*` or `*.ts`, which now covers top-level files only (write `.` or `**` for the whole project) — and a leading `**/` with a same-named top-level directory (`**/name/**`). Confirm the README, then re-stamp with `prospec knowledge verify`. In a glob, `[` opens a character class: write `[[]` for a literal bracket. A path without `*` is literal, so `app/[id]` names that directory and `src/?.ts` is not a wildcard.

`prospec check` reports `unsupported-module-path` (WARN) for a path it cannot read as written — one outside the project, one beginning with `:`, or a glob holding a brace, a `..` segment or an absolute root — and suggests a rewrite. Such a module path contributes nothing to freshness, so a stamp covers none of its files until it is rewritten. `knowledge.generated_artifacts` is read by the same rule, and a refused pattern there excludes nothing. A single `*` in a generated pattern no longer reaches deeper files either: `src/gen/*.ts` stops excluding `src/gen/sub/*.ts`, so the module reads stale after every regeneration until the pattern is rewritten as `src/gen/**`. A `.prospec.yaml` that resolves outside the project, such as a symlink to a shared file, is unsupported: the check reports skipped instead of reading it.

Commit-time fields come from `git log -1` per path group. A project-root module's `last_src_commit` also moves with the commit that re-stamps it; these fields are reported only, and freshness stays judged by digest.

Project commands now warn on stderr about unknown field names in `.prospec.yaml` (see the [Configuration Reference](../reference/configuration.md)). A configuration written by an earlier `prospec init` may contain `tech_stack.source`; `prospec upgrade` removes it together with any other unknown nested field, so the warning stops after the upgrade. Extra top-level fields are kept, and their warning remains until you rename or remove them.

## Upgrade to 2.10.0

Update the binary before running `prospec upgrade`: the synced Skills require CLI 2.10.0 or later for source-digest freshness and Knowledge sync before review.

**Breaking:** Knowledge freshness is judged by a digest of each module's source content instead of commit dates, so a same-day follow-up commit or a merged older branch no longer reads fresh. After upgrading, every module whose `module-map.yaml` entry has no `source_digest` reads stale: `knowledge-health` warns, and a change touching that module is held at the Knowledge sync gate until it is re-stamped.

For each module, confirm its README still matches the source, then run `prospec knowledge verify <module>`; it records `source_digest` beside `last_verified`. Re-stamp only after that review — the stamp asserts the knowledge was checked. A shallow clone is now judged by digest instead of being skipped, with the report's commit-time fields left null.

Complete Knowledge updates before the final test record and review baseline. The standard route is now implement → knowledge-update → review → verify → archive; proven backfill prepares Knowledge after promote and before verify.

Run `prospec status` and `prospec check --strict` after upgrading.

## Upgrade to 2.9.0

Update the binary before running `prospec upgrade`: the synced Skills require CLI 2.9.0 or later, including configurable test timeouts and in-repository directory-symlink evidence support. No configuration change is required for existing behavior.

For test suites that need more than the default 900,000 ms (15 minutes), optionally set `tech_stack.test_timeout_ms` in `.prospec.yaml` to a positive integer up to 2,147,483,647 ms. When a test command resolves, an invalid value records an unprovable attempt without running tests. Changing the timeout makes prior test evidence stale; re-run `prospec check --record-tests`. See the [Configuration Reference](../reference/configuration.md).

`init` and full `agent sync` now maintain a marked `.gitignore` block for local artifacts and generated Skills. Content outside the block is preserved; inspect any warning about another ignore rule still hiding a Skill. `agent sync --cli <name>` does not update the block.

Run `prospec status` and `prospec check --strict` after upgrading.

## Upgrade to 2.8.0

Update the binary before running `prospec upgrade`: the synced Skills require CLI 2.8.0 or later for explicit related-module scope. No configuration change is required.

Story creation no longer infers modules from keywords. Update scripts to pass `--related-module <module>` (repeatable), or `--no-related-modules` when none apply. Creation without either option is refused before writing artifacts.

Existing changes with an absent `related_modules` declaration remain readable but block knowledge-sync and archive. Declare their complete scope with `prospec change related-modules <modules...> --change <name>`, or `prospec change related-modules --no-related-modules --change <name>` after determining none apply. This replaces the complete list; an explicit empty list means none, while an absent declaration means unknown. Independent requirement-based gates still apply.

Unattributed auto-draft groups now fail without creating scaffolds. Determine their scope and create explicitly; attributed groups continue normally. See [Change management](../reference/cli-reference.md#change-management-commands) for the command contracts.

Run `prospec status` and `prospec check --strict` after upgrading.

## Upgrade to 2.7.0

Update the binary before running `prospec upgrade`: the synced Skills now require CLI 2.7.0 or later for the test evidence assessment contract. No configuration change is required for existing behavior.

If your tests do not consume AI Knowledge, optionally add this to `.prospec.yaml`:

```yaml
test_evidence:
  exclude_knowledge: true
```

Record a successful test run with the new policy before expecting reuse. Subsequent Knowledge-only edits can reuse compatible evidence; changes to the policy, configuration, command or other test inputs require a new run. Explicit `prospec check --record-tests --change <name>` never reuses certified evidence. Review and pre-merge CI still apply. See the [Configuration Reference](../reference/configuration.md) for configuration conditions and path restrictions, and [Review and test evidence](../reference/cli-reference.md#review-and-test-evidence) for the evidence workflow.

Run `prospec status` and `prospec check --strict` after upgrading.

## Upgrade to 2.6.0

Update the binary, then run `prospec upgrade` to sync the delegation guidance. No configuration migration is required.

New delegation tickets use V2 and allow bounded sibling-worktree branch and stash activity. Existing V1 tickets remain readable and retain exact comparison. Older CLI versions are not guaranteed to read V2 tickets; coordinate CLI versions before sharing new delegation state. Protected or unreadable differences still require inspection, and recovery remains an explicit human decision. See [Delegation commands](../reference/cli-reference.md) for the policy and its endpoint-detection limits.

Run `prospec status` and `prospec check --strict` after upgrading.

## Upgrade to 2.5.0

Update the binary before running `prospec upgrade` so the synced Skills can use the new `history` commands. No configuration migration is required.

Archive and abandoned bundles created in linked worktrees now live in the corresponding main-worktree project. Active changes, configuration, Feature Specs and Knowledge remain in the source project. Before removing a worktree that contains older local history, inspect and import it:

```bash
prospec history paths --json
prospec history import --from /path/to/source-project --dry-run
prospec history import --from /path/to/source-project
```

Import retains source bundles; resolve reported conflicts or failures before removing the source worktree. Finish `prospec archive finalize <name> --bundle <archiveIdentity>` in the original source project before removing it. Scripts must use the CLI-returned paths and identities rather than reconstructing paths under the current worktree. Main-worktree storage does not back up the repository or Git objects. See [History commands](../reference/cli-reference.md) for supported topology and failure reporting.

Run `prospec status` and `prospec check --strict` after upgrading.

## What's new in 2.0

Prospec 2.0 turns SDD from a guided sequence into a **gated, resumable pipeline**: Skills retain judgment, while the CLI owns state transitions, evidence, and spec landing.

| Capability | What changes in 2.0 |
|------------|---------------------|
| **Stronger planning** | Independent architecture and task verifiers check layering, blast radius, reuse, REQ traceability, task ordering, and TDD closure before implementation. Quantitative acceptance targets need a measured baseline; unmet gaps need a closing mechanism and estimated improvement. Full-scale plans can compare multiple candidate architectures; standard plans must state the simpler alternative. |
| **Gated, resumable execution** | `prospec status` routes the next station, names its canonical Skill as the action and the resolved skill file as a fallback, and names its entry gate. Station instructions are loaded at every transition — through the host's own skill mechanism where the agent registry declares one, by reading the file everywhere else; state-changing commands refuse illegal transitions instead of relying on prose discipline, and `implemented` plus every `review merge` require a fresh green test attempt recorded by `prospec check --record-tests` (a project with no test command or a proven backfill passes with a `tests: not-adjudicated` WARN). Design is conditional, Knowledge Update is a formal station, and quick/backfill routes remain explicit. A `verified` change whose latest grade is B/C/D is routed back to verify, and a plan or tasks station whose recorded verifier result is FAIL is routed back to itself. Archive and verify gates are adjudicated per change: a sibling change's missing evidence never blocks the target (the shared whole-tree evidence digest still does). |
| **Escalation with bounded retries** | Planning, review and verify share lifetime escalation history. A repeated pending event offers re-scope, abandon or break-glass; only an explicit human reason grants one new attempt for that event and station. Accepted replay consumes no grant, tests remain independent, and status/verify/archive preserve override reasons after PASS. |
| **Self-correcting quality** | Drift can draft a bounded follow-up, review uses fresh-context verifier loops and circuit breakers, Verify records judgment provenance, and Archive checks requirement landing fidelity before the trust zone changes. Recurring corrections can graduate through the human-approved learning pipeline. |

### Upgrade from 1.3

Upgrade an existing 1.3 project in this order:

1. Update the standalone binary (or your pinned GitHub devDependency) to 2.0.
2. Run `prospec upgrade` in the project. The CLI records the installed version, re-syncs agent assets, refreshes the deterministic scan, creates only missing init docs, and reports format/trigger gaps.
3. Invoke the bare `prospec-upgrade` Skill using your host's syntax. Review and approve each proposed curated-document migration; authored content is not silently overwritten.
4. Review these behavior boundaries before resuming work:
   - Explicit Skill syntax is host-specific (`/` for Claude Code and Copilot, `$` for Codex, bare name/browser selection for Antigravity); shared prose and automation use the bare `prospec-<name>` identity.
   - Lifecycle commands enforce more entry gates and may refuse shortcuts that 1.3 accepted. Use `prospec status` as the resume point instead of editing lifecycle metadata by hand.
   - The standard post-Verify path is now `verify → knowledge-update → archive`; Knowledge changes join the same feature commit, while Feature Specs still graduate at Archive.
   - The L1 Knowledge entry point is `{base_dir}/index.md`. If a project still relies only on legacy `ai-knowledge/_index.md`, preserve its authored content in the root index before removing the orphaned file; the retired compatibility branch no longer performs that relocation.
5. Run `prospec status` and `prospec check --strict`, resolve newly enforced failures, then continue from the station reported by the CLI.

The major version signals **workflow-contract changes**, not a forced rewrite of your product code or existing Markdown specs. The upgrade path preserves current project choices and asks before judgment-based document edits; stricter refusals and host invocation syntax are the compatibility boundaries to plan for.
