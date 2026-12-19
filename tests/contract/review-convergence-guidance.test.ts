import { readFileSync } from 'node:fs';
import { renderTemplate } from '../../src/lib/template.js';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(file, 'utf8');
const refs = 'src/templates/skills/references/';
function section(text: string, heading: string): string {
  const start = text.indexOf(heading);
  expect(start, heading).toBeGreaterThanOrEqual(0);
  const tail = text.slice(start + heading.length);
  const end = tail.search(/\n(?:#{1,2} |---)/);
  const body = end < 0 ? tail : tail.slice(0, end);
  expect(body.trim()).not.toBe('');
  return body;
}

function bullets(body: string): string[] {
  return [...body.matchAll(/^- \*\*([^*]+)\*\*:/gm)].map((match) => match[1]!);
}

describe('review convergence guidance', () => {
  it('defines exactly two recovery paths and preserves authorization and test gates', () => {
    const body = section(read(`${refs}circuit-breaker.hbs`), '## Findings-Based Recovery');
    expect(bullets(body)).toEqual(['All resolved', 'Inactive carry', 'Boundaries', 'Authorization']);
    expect(body).toMatch(/complete snapshot.*all resolved.*explicit empty snapshot/);
    expect(body).toContain('suppress only ratio/oscillation triggers through either path');
    expect(body).toContain('only `minor` or `major` with `round_activity=false`. A major still blocks review.');
    expect(body).toContain('New, reopened or severity-increased findings make the whole round active');
    expect(body).toContain('a missing snapshot, unknown unresolved severity or missing/unknown activity never establishes inactive recovery');
    expect(body).toContain('missing/unknown status remains unresolved.');
    expect(body).toContain('Recovery never suppresses `persistent_test_failure` or bypasses the fresh-test gate.');
    expect(body).toContain('An empty payload alone proves no convergence.');
    expect(body).toContain('admission still requires any current-event review grant before the attempt.');
    expect(body).toContain('a review grant never authorizes verify');
    expect(body).not.toMatch(/reset (?:the )?(?:ratio|history)|discard (?:the )?history/);
    const dimensions = section(read(`${refs}circuit-breaker.hbs`), '## Circuit Breaker Dimensions');
    expect(dimensions.match(/unless Findings-Based Recovery applies/g)).toHaveLength(2);
    expect(dimensions).not.toContain('When oscillation is detected on any active signature');
  });

  it('qualifies both historical triggers in the skill loop before its early-stop instruction', () => {
    const text = read('src/templates/skills/prospec-review.hbs');
    const step = text.split('\n').find((line) => line.startsWith('5. **Circuit Breakers & Hard Cap**:'));
    expect(step).toBeDefined();
    const check = (line: string) => {
      expect(line).toContain('Retain ratio and flip history but suppress ratio/flip triggers when the complete snapshot is all resolved or only carried minor/major rows remain with explicitly inactive round activity.');
      expect(line).toContain('Missing activity cannot prove inactivity. Recovery never clears a major or bypasses current-event review authorization and the test gate. Apply skill early-stops');
      expect(line).not.toMatch(/zero criticals.*(?:suffices|converged)/);
    };
    check(step!);
    for (const clause of ['suppress ratio/flip triggers', 'all resolved', 'only carried minor/major',
      'explicitly inactive', 'never clears a major', 'or bypasses']) {
      const changed = step!.replace(clause, 'activate ratio/flip triggers');
      expect(changed).not.toBe(step);
      expect(() => check(changed)).toThrow();
    }
  });

  it('pairs each option with its default, comparison and stop policy in the owning dimension', () => {
    const rendered = renderTemplate('skills/references/circuit-breaker.hbs', {});
    const body = section(rendered, '## Circuit Breaker Dimensions');
    const [cap, flip, ratio] = body.split(/^### \d+\. /m).slice(1);
    expect(cap).toContain('`--max-rounds` (default 3) applies to this merge.');
    expect(cap).toMatch(/At in-loop round 5, use only same-round corrections.*even with a grant\..*re-scope or abandon\./);
    expect(flip).toContain('flips ≥ `--max-flips` (default 2)');
    expect(ratio).toContain('`fix_induced_ratio` > `--max-fix-induced-ratio` (default 0.5)');
  });

  it('separates the skill limit and critical-only zero delta from CLI trips', () => {
    const dimensions = section(read(`${refs}circuit-breaker.hbs`), '## Circuit Breaker Dimensions');
    const check = (text: string) => {
      const [cap, , , stop] = text.split(/^### \d+\. /m).slice(1);
      expect(cap).toContain('At or above the effective threshold, unresolved `CRITICAL` findings stop automation.');
      expect(cap).toContain('If an unresolved major alone blocks review at the cap, the skill stops for human action without inventing a CLI trip.');
      expect(cap).toContain('The CLI blocks a new round until an explicit `--max-rounds` covers it.');
      expect(cap).toContain('A same-round correction retaining unresolved majors preserves that stop.');
      expect(stop).toContain('**Zero Delta**: Stop when the prior round required critical fixes and the fix round leaves none resolved, never a major-only batch.');
      expect(stop).toContain('**Suite Regression**: Any fix turns previously passing unrelated tests red (immediately reverted).');
      expect(stop).toContain('Confirmed criticals require a fail-then-pass mutation-verified test pin before fix application');
    };
    check(dimensions);
    for (const clause of ['at the cap', 'without inventing a CLI trip', 'explicit `--max-rounds`', 'preserves that stop', 'Stop when', 'never a major-only batch', 'Any fix']) {
      const changed = dimensions.replace(clause, 'always');
      expect(changed).not.toBe(dimensions);
      expect(() => check(changed)).toThrow();
    }
  });

  it('keeps activity tri-state, sticky within a round and stable on receipt repair', () => {
    const body = section(read(`${refs}review-format.hbs`), '## Round Activity');
    expect(bullets(body)).toEqual(['Meaning', 'Persistence', 'Receipt integrity']);
    expect(body).toMatch(/new row.*resolved.*unresolved.*severity increase/);
    expect(body).toMatch(/same payload.*cannot erase/);
    expect(body).toMatch(/absent.*unknown.*never false/);
    expect(body).toMatch(/valid positive safe integer.*round/);
    expect(body).toMatch(/repair.*replay.*reuse.*saved/);
    expect(body).toMatch(/older.*replay.*never replaces/);
  });

  it.each(['docs/reference/cli-reference.md', 'docs/reference/cli-reference.zh-TW.md'])('%s carries both paths and activity in separate command bullets', (file) => {
    const text = read(file);
    const entry = text.slice(text.indexOf('- **`prospec review merge --findings'));
    const body = entry.slice(0, entry.indexOf('\n- **`', 1));
    expect(body.trim()).not.toBe('');
    const recovery = body.split('\n').filter((line) => line.includes('round_activity=false'));
    const activity = body.split('\n').filter((line) => line.includes('round_activity="true|false"'));
    expect(recovery).toHaveLength(1);
    expect(activity).toHaveLength(1);
    expect(recovery[0]).toMatch(/all resolved/);
    expect(recovery[0]).toMatch(/minor.*major.*persistent_test_failure/);
    expect(activity[0]).toMatch(/unknown/);
    expect(body).not.toMatch(/--converged/);
  });
});
