# Grade eligibility

This maintainer experiment checks the pure decision after applicability has been resolved.
It cannot establish that a station, evidence or authorization permits a write.
The ordinary CLI, build, Vitest suite and downstream workflows need neither Lean nor Lake.

## Reproduce

Use the repository's Node and pnpm environment with `pnpm install --frozen-lockfile`.
Put the bin directory of the [Lean 4.24.0 release](https://github.com/leanprover/lean4/releases/tag/v4.24.0)
on PATH for these commands only, or use an existing Elan installation with the local
[toolchain pin](lean-toolchain). Check the archive SHA-256 against the release asset digest.
From the repository root run

```sh
node --import tsx tests/lean-grade/run.ts
node --import tsx tests/lean-grade/run.ts --mutant
```

The [manual workflow](../../.github/workflows/lean-grade.yml) runs only the first command.
Choose **Lean grade verification** in Actions and run it on the desired ref once the
workflow exists on the default branch. The second command adds the local fault experiment.
Each Lake invocation has a 120 s timeout. Build errors, invalid receipts and timeouts fail
the command and do not count as counterexamples.

## What the checks establish

- [Grade.lean](Grade.lean) scores any finite input using a pattern table.
  [Check.lean](Check.lean) checks the three theorem signatures and prints the
  [axiom dependencies](https://lean-lang.org/doc/reference/latest/Axioms/) of each proof and scoring function.
  Only `propext`, `Classical.choice` and `Quot.sound` are allowed. The source check
  also rejects proof holes and local axiom declarations. The proofs cover all model
  inputs. The checks assume trusted Lean tools, sources and local build cache.
- [The corpus](corpus.ts) sends indexed JSON lines to [Replay.lean](Replay.lean).
  Each list contains PASS, WARN, FAIL, not-applicable or not-adjudicated results.
  `machine` carries no grader. `fresh` and `session` are selected judgments
  (fresh-subagent and in-session). These three lists form the input to `computeGrade`.
  The natural number `warnings` becomes that many narrative strings in TypeScript.
  Name, order and message text have no grading significance.
- The complete judgments for `applySelfVerifiedCap` include both selected judgment
  lists plus `extraFresh` and `extraSession`. Extra results never count as failures or
  warnings. Their graders still count. The service currently filters judgments from
  the selected dimensions. The extra lists exercise the wider pure helper contract.
- [The runner](run.ts) compares raw grade, final grade and `gradeAdvancesStatus` on
  that final grade. Both sides must agree with the hand-scored anchors. Finite replay
  provides evidence about TypeScript, without proving equivalence. The local experiment
  also runs the original through the same transpiler before applying the
  [shared C to A edit](../helpers/grading-mutant.ts) once in memory. It requires
  a concrete change from C and ineligible to A and eligible.

## Reference run

On macOS 27.2.1 arm64, Node 24.20.0, pnpm 11.3.0, Lean 4.24.0 against the
production functions at `38c3eea1`, all three proofs passed. The failure theorem
used all three allowed axioms, the other two only `propext`.

The 16 anchors plus 1,280 generated rows (0–3 machine failures × 0–3 machine warnings
× 0–3 narratives × five results × four judgment groups) produced 0/1,296 original
differences and 643/1,296 differences after the single edit. One machine FAIL with
an in-session PASS and no warnings gave `C C false` versus `A A true`.
These are row counts for one fault, not a mutation coverage estimate.

One download, SHA-256 check, extraction and version check took 18.897 s.
Time the second command twice in a fresh checkout with dependencies installed.
Wall time includes Node startup and the local fault experiment. Cold means an empty
Lake build cache. These are single observations, not latency targets.

| Cache | Proofs and build | Original replay | Entire command |
|---|---:|---:|---:|
| Cold | 1,280 ms | 305 ms | 2,017 ms |
| Warm | 501 ms | 304 ms | 1,190 ms |
