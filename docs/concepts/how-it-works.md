# How it works
[繁體中文](./how-it-works.zh-TW.md) • [Documentation](../README.md)

Prospec keeps two kinds of project history. Each change updates the specifications and Knowledge that guide later work. Recurring lessons can become team rules.

```mermaid
flowchart TD
    E([Explore]) --> S([Story]) --> P([Plan]) --> T([Tasks]) --> I([Implement]) --> KU([Knowledge Update]) --> R([Review]) --> V([Verify]) -- Entry Gate --> A([Archive]) -- periodic --> L([Learn])

    V -. quality_log .-> L
    R -. findings .-> L
    L -- human-approved --> RULES[("Constitution + _playbook<br/>team rules accumulate")]

    KU --> AK[("AI Knowledge<br/>affected modules")]
    A -- Spec Sync --> FS[("Feature Specs<br/>graduate at archive")]

    AK -.-> NEXT["Context for the next change"]
    FS -.-> NEXT
    RULES -.-> NEXT
    NEXT -. context .-> P

    classDef asset fill:#eef7ff,stroke:#2b6cb0,stroke-width:2px;
    classDef gain fill:#e9f9ee,stroke:#2f855a,stroke-width:2px;
    class AK,FS,RULES asset;
    class NEXT gain;
```

At the end of implementation, the agent updates affected module documentation before recording final tests and review evidence. **Archive** checks Knowledge freshness and syncs requirements into Feature Specs. The team can promote recurring lessons from review findings, `quality_log` and session corrections into the playbook or Constitution **only with human approval**.

The diagram shows the standard path. It is also **scale-aware**: a `quick` change skips Plan entirely (`story → tasks`), whether selected autonomously in Draft-First, confirmed by the human in interactive mode, or assigned by `prospec change auto-draft`; and brownfield backfill enters through `prospec-promote-backfill` before Verify rather than replaying the standard planning path. Archive-time gates remain the backstop — see [Right-Sized Process](./workflow.md#right-sized-process-scale) and [Backfill](../guides/backfill.md#backfill-bringing-brownfield-code-into-the-trust-zone).

## Skill ↔ CLI Cooperation Model

Start with `prospec status` to see the next station and any blockers. Ask your AI agent to run the named Skill. For example, `prospec-tasks` breaks the plan into tasks and calls the CLI to record the verifier report.

The two parts have distinct responsibilities.

- **Skills** guide interviews, architecture decisions, adversarial review and design assessment. For Verify, the agent submits judgments and supporting evidence.
- **The CLI** creates scaffolds, validates reports, checks prerequisites and writes workflow state. `prospec verify record` combines the submitted judgments with machine checks to compute and record the grade.

```
  User ⇄ AI Agent (Skills)
         │
         │  (1) Asks questions & guides SDD workflow
         │  (2) Executes high-level judgment (prose, review, code)
         ▼
  Skill Execution Loop
         │
         │  Under the hood: Skills call `prospec <command>`
         ▼
  `prospec` CLI (Deterministic Engine)
         │
         ├── Scaffolding (story / plan / tasks)
         ├── Lifecycle & Metadata (status / scale / progress)
         ├── Deterministic Audits & Grading (check / verify record / review merge)
         └── Knowledge & Spec Sync (archive / knowledge update / learn upsert)
```

**Example**

If a change already marked `verified` earns C on a later run, its status stays `verified`. Archive checks the latest grade and refuses it even with `--allow-incomplete`. Run `prospec status`, address the findings and repeat verification to earn S or A. See [workflow gates](./workflow.md#resuming-a-change).

## What is enforced, and by what

Each layer answers a different question.

- **CLI-enforced (deterministic)** — The CLI checks task completion and test evidence for the target change. `prospec check` reports repository-wide Knowledge health. Verify grades affected or uncertain findings and lists unrelated gaps separately in `verify.md`.
  A code edit for another change can invalidate this change’s evidence because the snapshot spans the working tree.
- **Skill-directed (procedural)** — Skills specify when to ask for approval, what evidence to collect and when to stop.
  For example, Skills require a side-by-side comparison before you choose. The CLI checks the recorded authorization and audit when routing or advancing to tasks.
  Skills instruct an agent to follow. They bind an agent that follows its instructions; only the
  CLI's own refusals bind one that does not.
- **Model judgment (bounded)** — REQ intent versus code (verify 2/5), the adversarial review search,
  design conformance to a UI change's declared Design Source, and a `quick` change's Knowledge-impact review, whose spec impact is judged
  against the actual diff because that scale has no delta-spec. Quality here follows the tier you
  route to. Prospec measures that rather than assuming it — the bounded, fixed-scenario evaluation
  and its recorded limits live in [`scripts/workflow-eval/README.md`](../../scripts/workflow-eval/README.md)
  — so read a passing gate as evidence about that run, not as a reliability claim about models.

## Core principles

Six principles guide the generated Skills, configuration and project layout.

1. **Progressive Disclosure First** — never load all info at once; index → details
2. **Spec is Source of Truth** — changes documented in specs before code
3. **Zero Startup Cost for Brownfield** — no need to document the entire codebase upfront
4. **AI Agent Agnostic** — Markdown Skills support Claude Code, Codex, GitHub Copilot and Antigravity
5. **User Controls the Rules** — the Constitution is user-defined; the CLI lists its rules and severities mechanically, and verify's audit grades the change against them
6. **Language Policy** — change artifacts in the language you choose at `prospec init` (default: English); the trust zone (AI Knowledge base, Feature Specs, Constitution) in the language `trust_zone_language` sets (default: English); code, technical terms, and git commit messages always in English
