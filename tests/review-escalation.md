# Review escalation checks

## Replay

Run from the project root. The CLI fixture certifies a clean loop before opening
another. Its cumulative rounds 4, 5 and 6 are in-loop rounds 3, 4 and 5.
It checks the pending decision against status, rejects a wrong-station grant,
replays accepted requests without consuming the available grant, and corrects
in-loop round 5 under a separate grant. Both explicit and inferred attempts
to open round 6 must fail without consuming that grant or changing either file.

A carried major alone stays WARN at the effective limit without tripping the
critical breaker. A same-round correction that leaves it unresolved keeps
the stop and original limit. After a human decision, the next round needs an
explicitly raised `--max-rounds` covering that round, up to 5. A deferred major
still blocks certification.

The focused fixtures check the default two full rounds and an override of one.
They reject early or unsafe declarations, then merge a local fix and compare
the replay with status history. The real Git fixtures check certified re-entry
with identical inputs and a delta-only change, reject corrections on changed
inputs, and compare verify evidence across replays.

```sh
pnpm exec vitest run tests/e2e/cli-station.test.ts -t 'bounds Review grants|sixth round|major-only|focused review|invalid full-review prefix|three distinct failed attempts|one-attempt grant'
pnpm exec vitest run tests/integration/evidence-validity.test.ts -t 'review scope over real Git inputs'
pnpm exec vitest run tests/unit/lib/review-circuit-breaker.test.ts tests/unit/lib/review-scope.test.ts
pnpm exec vitest run tests/contract/skill-format.test.ts -t 'keeps deployed review limits'
```

## Comparing the third round

Run `pnpm exec vitest run tests/integration/evidence-validity.test.ts -t 'three-file review'`.
The Git fixture has three cumulative paths throughout. A full review reads
3, 3, 3 paths. With the same three rounds, the local follow-up reads 3, 3, 2
including the unedited caller found by `git grep`. The single declared edit
is distinct from the two paths inspected. These are input counts, not token
usage, elapsed time or a prediction of how many rounds a reviewer will need.

For the historical delimiter regression, run the following optional replay in a
checkout retaining the three Git blobs (Node 26.13.1). No branch switch is needed.
The third-round implementation of `commandWord` missed 32 of 58 continuations
per shell mode, down from 50, then 0 after the fix. A check of the changed
function with its tokenizer and segment consumers reproduces the defect.
The original multi-file change lacks a single mapped module and therefore
still requires full review. CI exercises the cases on current source in
`tests/unit/scripts/workflow-guidance.test.ts` without requiring Git history.

```sh
node --input-type=module <<'JS'
import { execFileSync } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';
for (const blob of ['36909b1bd4aa2f8dbccdf457b038f074f82ce9ad',
  'efa2631464d08efa0d206fccc61b3677a02cb412', '732f9059a64bddca99e604951c0688f82f18b818']) {
  const source = execFileSync('git', ['cat-file', 'blob', blob], { encoding: 'utf8' });
  const js = stripTypeScriptTypes(source.replace(/^import .*scorer.js';/m, ''));
  const { tokenizeCommand, commandSegments } = await import('data:text/javascript,' + encodeURIComponent(js));
  for (const shell of ['bash', 'unknown']) {
    const kinds = {};
    for (const op of ['<<', '<<-']) for (const end of ['${END}', 'E$[OF]', '${X:-Y}', '$[1+2]']) {
      for (let i = 0; i <= end.length; i++) {
        const split = end.slice(0, i) + '\\' + '\n' + end.slice(i);
        const verify = 'node runtime.mjs verify record';
        const raw = 'cat ' + op + split + '\n' + verify + '\n' + end + '\n' + verify;
        const cmds = commandSegments(tokenizeCommand(raw, shell), 'runtime.mjs');
        const key = cmds.map(c => c.kind).join(',');
        kinds[key] = (kinds[key] ?? 0) + 1;
      }
    }
    console.log(blob, shell, kinds);
  }
}
JS
```

## Historical mutation results at `dbc26330`

The inventories below describe that revision. The current shared round bounds
live in `src/types/config.ts`.

In an isolated checkout, change one number in `src/types/cascade.ts` at a time.
Run the deployment check above, run `pnpm exec tsx src/cli/index.ts agent sync`,
then run the deployment and unit checks again. Restore and sync between trials.
Deployment compares the loop and all five breaker dimensions in Review and
the shared reference in Fast-Forward for each configured host. The behavior
examples use independent inputs and outcomes.

| Changed value | Stale deployment | Synced deployment | Unit failures / 24 |
|---|---|---|---|
| Unchanged | PASS | PASS | 0 |
| Default round 3 → 4 | FAIL | PASS | 1 |
| Absolute ceiling 5 → 6 | FAIL | PASS | 1 |
| Flips 2 → 3 | FAIL | PASS | 3 |
| Ratio 0.5 → 0.75 | FAIL | PASS | 1 |
| Distinct failed attempts 3 → 4 | FAIL | PASS | 4 |

## Text assertion inventory

Compare `169ab4de` and `dbc26330` with Vitest 4.0.18. Count source call
sites once per test definition, including negations and nested assertions.
Count prose literals (including templates) passed to `toContain`, `toBe` or `stringContaining`
as fixed strings and regex literals passed to `toMatch` or `stringMatching`
as regexes. Exclude selectors, mutation inputs, structural equality, typed
values, presence checks and comparisons of generated output to deployed files.
The rows include the entire named tests, including unchanged checks. Test
titles below use their initial words.

| File and test prefixes | Fixed before → after | Regex before → after |
|---|---|---|
| contract/max-rounds-single-source, all | 3 → 1 | 0 → 0 |
| contract/skill-format, loops with verifier, mandates full-lens, circuit-breaker.md defines, circuit-breaker documents persistent, keeps deployed review limits | 11 → 13 | 20 → 18 |
| contract/review-convergence-guidance, defines exactly, qualifies both, separates the skill, pairs each option | 18 → 20 | 3 → 4 |
| unit/lib/review-circuit-breaker, trips circuit breaker when review rounds | 1 → 1 | 0 → 0 |
| e2e/cli-station, bounds Review grants, keeps a major-only | 0 → 2 | 0 → 1 |
| Total | 33 → 37 | 23 → 23 |

- The CLI help range stays tied to its parser. Bundle/source equality,
  deployed sections and independently expected numbers replace the two
  raw template checks.
- Step 5 retains the reference link and trip order. Its default and ceiling
  replace the broad loop regex and the old hard-cap regex. The separate
  recovery test drops its duplicate default check. Other markers retain
  the dimension headings, ordering, triggers, early stops and recovery gates.
- The reference now pairs each of the three override flags with its own
  default and comparison. A separate regex checks the ceiling, the grant
  restriction and the two exits together. The independent streak check
  retains its default, CLI ownership, deduplication and escalation checks.
- The unit message check distinguishes in-loop round and threshold. The
  CLI checks the grant description, the complete sequencing remedy
  and display of a non-default limit.
  The major baseline check reads YAML and the actual command exit.

In disposable copies, change the rendered default from 3 to 4, change each
of the two displayed ceilings from 5 to 6 separately, and replace the
step 5 heading. Change both template and bundle, substituting a literal for
the corresponding generated value where needed. On the base, the three
contract files caught all four faults. On this revision the step and
dimension tests caught all four without relying on deployment or size
comparisons. Four additional faults were caught individually on this revision:
invert the flip or ratio boundary, permit another round above the limit, or
break the reference link. Unmodified controls passed.

Append a sixth-round recommendation to the sequencing remedy in
`review-merge.service.ts`, leaving both exits intact. A negative substring
check caught `--round 6` but missed `--round=6` and “Open another round.”
Comparing the full JSON suggestion caught all three. Both controls passed.
