# Backfill: Bringing Brownfield Code into the Trust Zone
[繁體中文](./backfill.zh-TW.md) • [Documentation](../README.md)

Brownfield projects accumulate behavior that no Feature Spec describes. **Backfill** is a first-class, two-skill path that reverse-extracts that behavior from the code and graduates it into the spec trust zone (`prospec/specs/features/`) — and it **never writes the trust zone by hand** (archive stays the sole writer).

```mermaid
flowchart TD
    CODE[("existing<br/>brownfield code")] --> BF([Backfill]) -- "draft + human review" --> PR([Promote]) -- "scale: backfill<br/>(no plan/tasks)" --> K([Knowledge Sync]) --> V([Verify]) -- "spec-fidelity → S/A" --> A([Archive])

    A -- Spec Sync --> FS[("Feature Specs<br/>graduate into trust zone")]

    classDef asset fill:#eef7ff,stroke:#2b6cb0,stroke-width:2px;
    class CODE,FS asset;
```

1. **Extract** — `prospec-backfill-spec` reads the code (and tests, git history, docs) and writes `.prospec/changes/<name>/backfill-draft.md`; intent it cannot infer from code is marked `[NEEDS CLARIFICATION]`, never fabricated. Choose a safe, unused name and create only the draft.
2. **Review** — resolve every `[NEEDS CLARIFICATION]` (the *So that* value, target role, ambiguous AC) and confirm the candidate feature slug. This is the human gate. When `prospec status` lists a pending draft, return to `prospec-backfill-spec` for review and preserve the original.
3. **Promote** — `prospec-promote-backfill` turns the reviewed draft into the change scaffold (proposal + delta-spec + metadata) marked `scale: backfill`, `status: implemented`. Because the code already exists, backfill skips both `plan.md` and `tasks.md`. Keep the draft beside `metadata.yaml` as proof of origin. The Skill runs `prospec validate promote-scaffold --change <name>` before Knowledge sync. Start once with `prospec change story <name> --from-backfill-draft --related-module <module>` using the original directory name and repeating the module flag for every traced module. After interruption, follow `prospec status` to supply any retry difference and missing content without recreating the change.
4. **Knowledge Sync** — run `prospec knowledge update --change <name>` (it mints no module for a feature-slug REQ ID). Update the READMEs of the modules `prospec knowledge update --change` reports ∪ `metadata.related_modules`, then stamp them with `prospec knowledge verify <modules...>`. Complete this preparation before final validation.
5. **Final Verify** — `prospec-verify` grades **spec-fidelity** (each REQ's `file:line` must resolve). With proven `backfill-draft.md` provenance, classify pre-existing debt per rule using `applicability: pre-existing-code` and a non-empty `statement` covering its location, why the backfill did not introduce it, and current artifact compliance. Current-artifact violations, aggregate Constitution `FAIL`, and actual tests `FAIL` remain grade-bearing; an unavailable original baseline stays `not-adjudicated`, and so does tests without a current passing `prospec check --record-tests` run. Other gates and grade budgets still apply. By contract, code review is optional for proven backfill. S/A confirms the prepared inputs; a later effective-input edit requires renewed validation.
6. **Archive** — `prospec-archive` graduates the requirements into `prospec/specs/features/{slug}.md`. Only archive writes the Feature Specs.
