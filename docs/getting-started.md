# Getting Started
[繁體中文](./getting-started.zh-TW.md) • [Documentation](./README.md)

This page covers what the [README Quickstart](../README.md#quickstart) leaves out: every installation option, what the bootstrap commands expand to, and driving each station yourself. Its [prerequisites](../README.md#prerequisites) apply here too.

## 1. Install

The `prospec` CLI is the **essential deterministic engine** driving the SDD workflow runtime loop. Skills running inside your AI Agent (e.g. `prospec-new-story`, `prospec-plan`, `prospec-verify`, `prospec-archive`) automatically invoke `prospec` commands under the hood for scaffolding, lifecycle status transitions, quality_log recording, drift validation, and Feature Spec synchronization.

Ensure the `prospec` executable is available on your system `PATH`:

**Option A: Standalone Binary (Recommended & No Node.js Required)**
For macOS (Apple Silicon or Intel) and Linux x64, run the one-click installer script (installs to `~/.prospec/bin` and configures `PATH`):
```bash
curl -fsSL https://raw.githubusercontent.com/benwu95/prospec/main/install.sh | bash
```

For Windows x64, run the one-click PowerShell installer script:
```powershell
powershell -c "irm https://raw.githubusercontent.com/benwu95/prospec/main/install.ps1 | iex"
```

Both installers take the newest release by default. To pin a specific release, pass its tag (tags carry no `v` prefix) — as an argument on macOS/Linux, or via `PROSPEC_INSTALL_VERSION` when the script is piped into a shell that cannot forward arguments:
```bash
curl -fsSL https://raw.githubusercontent.com/benwu95/prospec/main/install.sh | bash -s -- 2.13.0
```
```powershell
$env:PROSPEC_INSTALL_VERSION = "2.13.0"
irm https://raw.githubusercontent.com/benwu95/prospec/main/install.ps1 | iex
```

Alternatively, download the archive for your platform from [GitHub Releases](https://github.com/benwu95/prospec/releases), extract it and put `prospec` or `prospec.exe` in a directory on your `PATH`.

- **Linux (x64)**: `prospec-linux-x64.tar.gz`
- **macOS (Apple Silicon)**: `prospec-macos-arm64.tar.gz`
- **macOS (Intel)**: `prospec-macos-x64.tar.gz`
- **Windows (x64)**: `prospec-windows-x64.zip`

**Option B: Pin as devDependency (Node.js projects)**
Install from a Git tag. The source build uses pnpm. Make sure the agent can find the project’s `node_modules/.bin` on its `PATH`.
```bash
npm install -D github:benwu95/prospec#2.13.0     # or: pnpm add -D github:benwu95/prospec#2.13.0
```

**Option C: Run on demand with npx (Node.js environments)**
Run a single command. This does not put `prospec` on the agent’s `PATH` for subsequent Skill calls.
```bash
npx github:benwu95/prospec#2.13.0 --version
```

> [!WARNING]
> We **do not recommend** global installation via `npm install -g` because global compilation of an unpublished fork may fail depending on your local Node/build environment. Use **Option A Standalone Binary** instead.

## 2. Bootstrap your project

Open a new terminal or restart the IDE after a `PATH` change. Run `prospec --version` in the agent’s shell. Skills synced by 2.13.0 require CLI 2.13.0 or later. If an older version appears, use `command -v prospec` (macOS/Linux) or `Get-Command prospec` (PowerShell) to locate it.

Run `prospec quickstart` in the project, then `prospec-quickstart` inside your AI agent, as shown in [step 2 of the README Quickstart](../README.md#2-bootstrap-your-project). What the two commands expand to on a greenfield or brownfield project is detailed at the end of step 3 below.

`prospec quickstart` runs `prospec init` followed by `prospec agent sync`. If `.prospec.yaml` already exists, it skips initialization and still syncs the configured agents. To run them separately, first use `init` to create the project skeleton and select your AI agents, then use `agent sync` to generate their instructions and Skills: Claude Code uses `CLAUDE.md` and `.claude/skills/`; Codex, GitHub Copilot and Antigravity use `AGENTS.md` and `.agents/skills/`.

## 3. Run your first change (inside your AI agent)

For a clear request, `prospec-ff` combines planning and can continue through implementation, review and verification. It stops for required approvals, including final sign-off before commit or archive. See [the first change example](../README.md#3-run-your-first-change-inside-your-ai-agent) and [cascade pauses](./concepts/workflow.md#cascade-and-pauses).

To drive each station yourself, invoke the Skills below using [your agent’s syntax](../README.md#skill-invocation). To resume in another session, run `prospec status` in the project and follow its suggested Skill or resolve the reported blocker first.

```text
🤖 Run inside your AI Agent chat:
prospec-explore                   # (optional) clarify the requirement first
prospec-new-story add-my-feature  # capture it as a structured story
prospec-plan                      # design the implementation (a `quick`-scale change skips this)
prospec-tasks                     # break the plan into an ordered task checklist
prospec-implement                 # implement task-by-task (no commit yet)
prospec-knowledge-update          # sync affected module Knowledge before review (implement's exit runs it)
prospec-review                    # adversarial review → fix loop
prospec-verify                    # validate; grade S/A opens the commit boundary
prospec-archive                   # archive + graduate Feature Specs
prospec-learn                     # (periodic) promote recurring lessons → team rules
```

That's the full SDD loop. Because `prospec-quickstart` already seeded AI Knowledge, the agent starts from an understanding of your modules. The full greenfield &amp; brownfield walkthroughs below break down every step `prospec quickstart` automates.

<details>
<summary>Greenfield vs. brownfield bootstrap — what the two commands expand to</summary>

### Greenfield (new projects)
`prospec quickstart` → `prospec-quickstart` is the whole bootstrap:

```bash
mkdir my-project && cd my-project
git init                               # prospec runs inside a git work tree
prospec quickstart --name my-project   # init + agent sync (interactive assistant + language selection)
# then, inside your AI agent:
prospec-quickstart                     # localize triggers · re-sync · generate AI Knowledge
```

Those two commands expand to:

```bash
# `prospec quickstart` runs:
prospec init --name my-project   # → select AI assistants (interactive checkbox)
                                 # → choose the doc language (default: English, or
                                 #   --language "Traditional Chinese (Taiwan)"); when it is
                                 #   non-English, also choose the trust-zone language
                                 #   (defaults to the same; --trust-zone-language skips the
                                 #   prompt). A [MUST] path-scoped Language Policy rule is
                                 #   seeded into CONSTITUTION.md from both; code and git
                                 #   commit messages stay in English
                                 # → creates .prospec.yaml + directory structure, and a
                                 #   managed block in .gitignore (review and commit it)
prospec agent sync               # → per-agent config + Skills (Claude Code → CLAUDE.md +
                                 #   .claude/skills/; Antigravity / Codex / Copilot →
                                 #   AGENTS.md + .agents/skills/)

# `prospec-quickstart` then, inside your AI agent:
#   • for missing non-English triggers, proposes translations for skill_triggers
#     and skill_exclusions, saves approved entries and re-runs agent sync
#   • prospec knowledge init → prospec-knowledge-generate (seeds AI Knowledge)
```

On a fresh repo, `prospec-knowledge-generate` produces a minimal Knowledge base that fills in as you ship changes. Then run your first change exactly as in step 3 above.

### Brownfield (existing projects)
The same two commands apply; `prospec-quickstart` reads your existing code into AI Knowledge. The raw scan lists git index members, including staged files, subject to sensitive-file and configured exclusions. Also stage intended new files before Knowledge freshness stamps and review/test evidence; existing tracked edits are read from the working tree without staging. If the project is not yet in git, run `git init`, then use `git add` to stage the source files to scan before running the AI finisher:

```bash
cd existing-project
prospec quickstart                      # auto-detects tech stack; runs init + agent sync
# then, inside your AI agent:
prospec-quickstart                     # localize triggers · re-sync · knowledge init · prospec-knowledge-generate
```

Those two commands expand to:

```bash
# `prospec quickstart` runs:
prospec init          # → auto-detect tech stack; select AI assistants; choose doc
                      #   language (default: English; --language to skip the prompt) and,
                      #   if non-English, the trust-zone language (--trust-zone-language);
                      #   adds a managed block to .gitignore (review and commit it)
prospec agent sync    # → per-agent config + Skills

# `prospec-quickstart` then, inside your AI agent:
prospec knowledge init       # → refreshes raw-scan.md and creates a module map, index and conventions only if missing
prospec-knowledge-generate  # → AI reads raw-scan.md, decides module partitioning,
                             #   creates modules/*/README.md + fills prospec/index.md
```

`knowledge init` scans the project structure and manifests. The `prospec-knowledge-generate` Skill then reads the code and documents each module. Run your first change as in step 3.

`knowledge init` captures *how* your code is structured, but brownfield modules usually still lack a Feature Spec describing *what* they do. Closing that WHAT-layer gap is its own first-class flow — see **[Backfill: bringing brownfield code into the trust zone](./guides/backfill.md#backfill-bringing-brownfield-code-into-the-trust-zone)**. It is not part of bootstrap, so run it whenever you choose.

</details>

> The full generated tree — every directory `prospec quickstart` and `prospec-quickstart` create —
> is in [CLI Reference — Generated project layout](./reference/cli-reference.md#generated-project-layout).
