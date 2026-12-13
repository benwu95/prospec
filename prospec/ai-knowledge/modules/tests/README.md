# Verification Suite

> 4-layer Vitest suite (fast-glob/git bypass memfs — 373 test files, 10,408 tests (unit 7306, contract 2439, integration 357, e2e 306)).
<!-- prospec:module-readme-format 2026-09-01 -->

<!-- prospec:auto-start -->

## Key Files

| File | Purpose |
|------|---------|
| `history-paths.test.ts` / `terminal-transfer.test.ts` / `history-import.service.test.ts` / `cli-history.test.ts` | Real-Git topology, no-clobber publication/failure boundaries, retained source copies, modern lineage and read-only dry-run/paths contracts |
| `change-abandon.service.test.ts` / `abandon-consumers.test.ts` / `change-abandon.test.ts` | Real Git preservation/publication faults, retry writer admission, archive/yield exclusion and in-process CLI flow |
| `config-diagnostics.test.ts` / `config-diagnostics.service.test.ts` / `config-diagnostics-output.test.ts` / `init-guidance.test.ts` | Raw finite-shape/opaque boundaries plus a schema-derived object-level guard, bounded unique/tied suggestions, silent readers and advisory read/parse skips; real-template init actual-host groups, empty onboarding, sync parity, preserved user/curated bytes and created/skipped/merged outcomes |
| `tests/unit/{lib,services,cli,types,scripts}/*.test.ts` | Isolated units — mock `node:fs` with memfs; one suite per station engine (`markdown-table`, `delegated-evidence`, `verify-grade`, `review-merge`, `lessons-ledger`, `artifact-validators`, `review-circuit-breaker`, `lens-yield`), baseline/assessment engines (`acceptance-baseline`, `requirement-assessment`, `verification-context`), service and formatter (incl. `change-acceptance`, `verify-context`, `learn-yield.service` / `learn-yield-output`, and CLI-owned review round counts: `change-metadata` round-keyed upsert, `review-merge` idempotency, `change-log` mismatch audit); heaviest are `services/archive`, `knowledge-update`, `upgrade`, `lib/config`, `module-detector`, `drift-*`. |
| `tests/contract/*.test.ts` | Format, registry, public-document and trust-zone pins, including bare Skill identities, host invocation matrices, registry↔program help completeness (both directions), skill negative-scope / bare-trigger hygiene, README parity, website release/version/social-preview readiness, and deployed artifacts — see [Contract Guards](./contract-guards.md). |
| `tests/unit/scripts/counts-*.test.ts` | Registry targets (one inventory total per site language), stamped local report, queue fallback; in-suite `sync-counts` needs `--from`. |
| `tests/integration/*.test.ts` | Init, change, upgrade, archive, four-host sync, station drift mutations. `evidence-validity` tests carried majors, counts and stale review. `knowledge-size-ratchet` pins saved FAIL, status count and both drafts in a real shallow clone. |
| `tests/e2e/cli-*.test.ts` | In-process via `helpers/run-cli.ts` (createProgram/runProgram, isolation tested in run-cli-helper). Covers init/version/help, change/spec, stations, knowledge/agent, check/MCP, upgrade/auto-draft, config errors and suppression, quickstart and MCP cwd/stdout. See [workflow diagnostics](../../../../tests/workflow-invariants.md). |
| `tests/e2e/cli-subprocess-smoke.test.ts` · `startup-modules.test.ts` | Real-subprocess coverage, including retired-command refusal in compiled and bundled entries, that lives outside the JS module boundary — shebang + bundled bin, exit-code propagation, non-TTY color (setup-color), mcp stdio startup; and the startup module-graph guard (REQ-CLI-045). Spawn `dist/cli/index.js`, so need `pnpm build`. |
| `tests/helpers/` | `mandatory-loads.ts` / `station-references.ts` (baseline projections); `git-fixture.ts` — `GIT_ID`, `gitIn` (fixture identity, maintenance off) and `imageOf` (bytes and modes); `no-child-process.ts` — `withoutSpawns(actual)` (memfs suites: every spawn fails without starting a process); `private-tmpdir.ts` — `usePrivateTmpdir(label)` gives a test file its own temp dir (`os.tmpdir()`/`snapshotRoot()` point there), removed in `afterAll`; every file building a delegation snapshot calls it (ticket- or stem-keyed cleanup leaks or races parallel workers); `routing-facts-grid.ts` — per-status facts. `workflow-sequences.ts` drives verify-record via fast-check. Replay shrunk commands and run `compare-workflow.ts` on demand per the workflow diagnostics above. |
| `tests/setup-env.ts` | vitest `setupFiles`: deletes `PROSPEC_PAUSE_AT` so a developer's or CI runner's pause override never reroutes a `status` assertion (in-process and spawned alike); a test of the override passes `env` or `vi.stubEnv` explicitly |
| `tests/fixtures/` | `startup-loading-baseline.json` (per-skill loading items + size ceilings), `workflow-eval/`, `lessons-harvest/`, `spec-sync-corpus/` (historical replay retained). |

## Public API

- `tests/contract/playbook-station.test.ts` checks every active entry's station declaration, the 7 approved compact entries, and service-plus-formatter output for every `SDD_STATIONS` value against the full-file token cost. `skill-format.test.ts` pins Startup loads, caps, cleanup rules, baseline ceilings and both languages' public docs; unit and CLI E2E tests cover parser, service and formatter behavior.
- No exports — test files run by `vitest run`. Entry: `pnpm test`.

## Dependencies

**Depends on:** all source modules (`lib`, `services`, `cli`, `types`) — the system under test.
**Used by:** none (leaf; the CI pipeline invokes it).

## Modification Guide

Lens changes require independent eight-lens expectations, alias/custom and threshold matrices, supplied/omitted/rejected merge identity checks, direct renderer and host-sync contracts. Mutations removing the must-run guard or a required lens/classification must fail behavior tests, independently of exact token baselines; retain both aggregate ceiling anchors.

1. **Add a unit test** — `tests/unit/{layer}/{name}.test.ts`; mock `node:fs` with memfs, `vol.reset()` in `beforeEach`.
2. **Add a contract test** — see [Contract Guards](./contract-guards.md). `skill-format` pins baselines, claims, headings, guidance and minor batching. Mutate Phase 6 exits there and in `plan-handoff`.
3. **Add an integration test** — `tests/integration/{flow}.test.ts`; drive multiple services over memfs.
4. **Add an E2E case** — Use `runCli` against src. Pin startup, hints and outcomes. `cli-workflow-diagnostics` checks refusal, bytes and routes. Seed audits and merges via CLI helpers. Build before `cli-subprocess-smoke`.
5. **Run one layer** — `pnpm vitest run tests/{unit|contract|integration|e2e}/`.
6. **Measure coverage** — `pnpm test:coverage --testTimeout=30000` (see Pitfalls).
7. **Change a delegated-receipt rule** — edit `delegation-protocol.hbs` and its section-scoped predicate in `skill-format.test.ts`; the nine pointer surfaces must keep only a link (a negative guard refuses re-inlined steps, ticket-flow invariants and detection limits anywhere in them), the protocol must render the same for every host, the user-facing descriptions (both CLI references) claim detection and preservation only, and every physical, bounded-wait, degradation, zero-mock, pointer, claim and downstream-neutral predicate needs a killing mutation. The delegation lib suites run real git in temp repos, each judgment condition has its own killing mutation, and the e2e suite pins that every `change delegate` mode leaves `.git` and the five facets byte-identical under a read-only `.git`.
8. **Add a machine-owned documentation count** — register each narrowly anchored target in `scripts/counts/registry.ts`, add completeness coverage in `counts-registry.test.ts`, then run `pnpm counts` and `pnpm counts:check`. Static test counts track inventory (total, layers and files); environment-dependent passed/skipped outcomes belong in execution reports.

## Ripple Effects

- Archive-finalize suites pin deprecated zero counters, complete slices, product refresh/declines, dry-run, captured symlink referents and retained partial writes. Template/skill/service/CLI changes ripple to contract + E2E expectations; public README, `docs/` page or website claims ripple to the section-scoped document contracts; a new station command needs a formatter unit test AND an E2E case. Release bumps update website/social-preview assertions in `skill-format.test.ts`; a CLI floor bump updates `version.test.ts` (2.12.0: the repository test queue and `prospec exclusive`).

## Pitfalls
- Knowledge regeneration fixtures test migration → map → index → clear → update, each writer’s comments/style/parsed values and no-op bytes separately; stamp/digest assertions parse YAML so retained quoting and wrapping cannot mask data correctness.

- Index-evidence fixtures stage intended inputs and pair ordinary untracked additions with staged counterparts. Shared-reader policies, root/subdirectory migration, recursive submodules and preservation mutations have real-Git pins; four-stage guidance has section/order and delete/move mutation coverage.
- Directory-replacement fixtures pair deletion with empty/untracked-child directories in root, nested-project and recursive submodule layouts; retain nested-checkout, FIFO and preservation refusals. Assume-unchanged file/symlink deletions in direct/nested submodules, symlink target ordering, full/opt-in integrity, repeat-deletion races, the unreported-directory reason and shared submodule observation counts have regression pins; compare previously recordable captures against the original implementation when identity must remain unchanged.

- Scope regressions distinguish omitted, empty and non-empty declarations, legacy replacement/no-op, independent blockers and partial auto-draft failure. Workflow fixtures declare their actual module scope before recording evidence. Artifact preservation tests separate metadata projection/AST updates from review JSON-cell carry-forward; cover reserved-key/opaque boundaries, alias binding, intentional snapshot replacement, legacy commands and refusal bytes. POSIX shell stdout is platform-scoped; command equality is cross-platform.

- Delegation V2 is pinned by `delegation-policy.test.ts` (pure guard pairs), `repo-state.test.ts` (lossless topology, identity exclusions and bounded retry), `delegation-worktrees.test.ts` (real sibling activity, mixed V1/V2, evidence-write faults and retained settlement observations) and issue-race/service/CLI suites. Cover non-current branch additions/moves/renames/deletions without siblings and late checkout of existing branches followed by commit/rebase and worktree retention/switch/removal; pair lifecycle admission with current-branch, non-branch-ref and unreadable guards. Pin historical reason round-trips and new `non-current-branch` evidence through service/formatter output, plus stash pop/clear, canonical aliases, reordered registrations and physical V1 failure/acceptance round-trips. Preservation tests still refuse sibling refs/stash changes. Run policy killing mutations with an applied-change assertion; restore the source before broader tests.

- Terminal history fixtures use real registered worktrees and compare complete inventories (bytes, modes, directory modes and symlink targets). Cover source-origin isolation, same-name exact finalize, pointer/journal failures, missing primary projects and cleanup interruption; fault injection is distinct from a real cross-filesystem run.

- The rendered metadata reference independently pins preservation without restoration, human choice and explicit authorization within its abandonment section; deletion and relocation mutations must fail.

- Abandon suites pin directory isolation (same-named successful archive, unsafe/missing history root, linked-record recheck), opposing staged/unstaged patches, byte/mode/link/deletion preservation, nested project scope and failure phases. Retry tests cover legacy/all scales, linked-record changes, incomplete sources and direct writers; Contracts cover all eight escalation-partial consumers; deleting each count/state/decision/authorization clause or relocating it outside the abandon section must fail. Path tests pin suffix gaps, one UTC date and unsafe/error refusal; real-Git tests retain three same-name histories, retry links and bytes, pin claim races and count boundaries (including zero and excluded gitlinks).

- Premise coverage spans schema/parser/contained-reader, read/write services, rendered contracts and `cli-premise` E2E. `helpers/premise.ts` explicitly authors verified fixtures for workflows advancing newly created stories; never make the production scaffold ready to repair fixtures. Its default source is `ai-proposed`, which pauses a standard/full change at plan, so a fixture whose subject is not the pause passes `withVerifiedPremise(text, 'user-observation')`. Refusal tests compare artifact bytes, and template mutation checks must prove the edit landed before judging failure.

- `plan-confirmation` covers input races, grants and replay. Pair pre-rename and claim cleanup faults. Check bytes, acceptance/events/grants, warnings and retained evidence. Use native realpath for Windows casing. Sign-off interleaving invokes the real verifier writer; `metadata-claim.test.ts` runs competing real processes. Backfill integration runs real exit-0/exit-1 tests through check→verify and retains artifact FAIL versus eligible debt. Formatter/command fixtures retain nested private staging paths, cycle safety and nonzero typed errors. Escalation fixtures also pin chronology, one-use grants and repair.

- Startup measurements use isolated real-Git status fixtures (no/current/stale report and in-flight change); assert the executed branch, not only a module ceiling, so archive cannot hide a report-dependent path. A node_modules ceiling cannot see project modules: an on-demand one (the git entry check) is pinned by name through the load counter's `lazy` list, with a positive control on a path that loads it.
- Invalid UTF-8 path refusal uses a real Git index on macOS and Linux, with additional Linux worktree coverage, keeping both platforms' test counts aligned. Project-file adapters instead skip each undecodable index record; inventory-backed import scanning retains the inventory's whole-source refusal.
- Snapshot and live-evidence regressions use real Git fixtures (`input-snapshot`, `drift-assessment`, integration `evidence-validity`, e2e `cli-station`); assert identity relations (equivalent commits preserve input digest, a source change after the stamp stales Knowledge across an equivalent commit, and re-stamping changes digest), latest-attempt safety, refusal byte identity and suite invocation counts; integration `knowledge-freshness-digest` drives the source-digest rule through real history rewrites, clones, line-ending and symlink settings, and submodules. Opt-in Knowledge fixtures also assert full/test scope isolation, policy compatibility, retained-input invalidation and force-run counters. memfs test-gate service tests inject the snapshot by partially mocking `drift-sources`' `computeTestState` (a `sequence` of digests models a mid-call change) and `fs-utils`' `atomicWrite` (`failOn` / `afterWrite` model a write failure or a concurrent edit between the exemption WARN and revalidation).

- fast-glob and git do NOT see memfs — drift-sources / check.service / knowledge-reader tests use real temp dirs, not `vi.mock('node:fs')`; project-file selector injection tests are paired with real-Git adapters, raw-scan, skeleton and import fixtures (root and nested projects, staged/untracked/ignored files, glob/literal exclusions, links and unavailable sources). `knowledge-format` renders source templates with guarded display-field fixtures. Ratchet tests pair injected deadline and missing-batch faults with real Git conversion fixtures. Use `withoutSpawns` in memfs suites that must avoid Git. Give spawning files the nearest sibling's file-level timeout (PB-010). The `50%` worker cap keeps real-Git hooks under their timeout during nested evidence runs.
- The CLI refuses outside a git work tree: a test running it in a temp dir must `git init` it (`gitIn`), and non-git branches are tested at service/lib level instead; `e2e/git-prerequisite.test.ts` sets `GIT_CEILING_DIRECTORIES` so its non-repository fixtures stay outside any enclosing repository.
- The subprocess smokes and the startup-modules guard spawn the built CLI via `process.execPath` — `pnpm build` must run first (no `pretest` hook) or they fail; the in-process `cli-*` e2e files run against `src` and need no build. The in-process runner (`helpers/run-cli.ts`) patches BOTH `process.stdout/stderr.write` AND `console.*` (vitest intercepts `console`, so a stream patch alone misses formatter output) and restores every global in a `finally` — its `run-cli-helper.test.ts` pins that contract.
- A fixture encoding a POSIX assumption (chmod `0o000` revoking read, signal-based kill) is unbuildable on Windows, where windows-smoke runs the same suite: gate it with `it.skipIf`/`describe.runIf` on `process.platform` and state inline which condition loses coverage there — the product behavior itself still holds.
- `pnpm mutate <path>` runs Stryker as an on-demand audit — never a gate, never in CI (a contract test pins that by enumerating every workflow file). A path is required. Cost = (static mutants) × (dependent-suite runtime); neither predicts it alone — `date-utils` 2 mutants/57 tests → 4s, `task-markers` 57 (26 static: module-level regex constants defeat `coverageAnalysis`)/416 tests → 9m09s. `--ignoreStatic` → 63.8s (8.6×) but scores those 26 as survived (89.47 → 45.61). Timeouts score as KILLED, so a loaded machine reports a higher score; `tests per mutant` is bistable (5.00 vs 1.00, identical runs) — never argue from it. Surviving mutants need human equivalence judgment.
- v8 instrumentation slows the real-temp-dir git suites past vitest's 5s default: bare `pnpm test:coverage` times out ~7 passing tests. Raise `--testTimeout`; a plain `pnpm test` is the authority on pass/fail.
- `vi.mock()` is hoisted above the file's own declarations; a literal `await import('…')` inside the factory resolves relative to the test file.
- Tests ARE type-checked: `pnpm typecheck` runs `tsc -p tsconfig.typecheck.json` (includes `tests/` + `scripts/`, `rootDir:"."`+`noEmit`) — a test-file type error fails the gate. Never re-add `tests` to that config's `exclude` (guarded by `tests/contract/typecheck-config.test.ts`); the build `tsc` stays on the base config and emits `src` only.

## Sub-Modules

- [Contract Guards](./contract-guards.md) — the `tests/contract/` pins and the assertion discipline that keeps them falsifiable
- [Workflow Evaluator](./workflow-evaluator.md) — the instruction-grading harness's suites, and why they are never model evidence

The release contract pins the 2.12.0 website and social-preview version; the version unit test pins the matching minimum CLI capability and evidence contract.

<!-- prospec:auto-end -->

<!-- prospec:user-start -->
<!-- prospec:user-end -->
