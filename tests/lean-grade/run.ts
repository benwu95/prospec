import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { QualityDimension } from '../../src/types/change.js';
import * as original from '../../src/lib/verify-grade.js';
import { grading } from '../helpers/grading-mutant.js';
import { cases, type Input } from './corpus.js';
import { checkProofs, checkSource, parseRows } from './validate.js';

const mode = process.argv[2];
assert.ok(process.argv.length === 2 || (mode === '--mutant' && process.argv.length === 3));
const cwd = fileURLToPath(new URL('.', import.meta.url));
const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const lake = (args: string[], input = '') =>
  execFileSync('lake', args, { cwd, encoding: 'utf8', input, timeout: 120_000, killSignal: 'SIGKILL' });

const start = performance.now();
const version = lake(['env', 'lean', '--short-version']).trim();
assert.equal('leanprover/lean4:v' + version, read('lean-toolchain').trim());
for (const file of ['Grade.lean', 'Check.lean', 'Replay.lean']) checkSource(read(file));
lake(['build', 'Grade']);
const proofs = lake(['env', 'lean', 'Check.lean']);
checkProofs(proofs);
console.info(proofs.trim());
console.info({ proofs: 'passed', version, ms: Math.round(performance.now() - start) });

function evaluate(impl: typeof original, input: Input) {
  const rows = (group: Exclude<keyof Input, 'warnings' | 'lateCaptureAdvisory'>) =>
    input[group].map((result, i): QualityDimension => ({
      name: group + i,
      result,
      ...(group === 'machine' ? { adjudicator: 'machine' } : {
        adjudicator: 'judgment',
        graded_by: group === 'fresh' || group === 'extraFresh' ? 'fresh-subagent' : 'in-session',
      }),
    }));
  const selected = [...rows('fresh'), ...rows('session')];
  const judgments = [...selected, ...rows('extraFresh'), ...rows('extraSession')];
  const raw = impl.computeGrade(
    [...rows('machine'), ...selected], Array<string>(input.warnings).fill('warning'), input.lateCaptureAdvisory,
  );
  const final = impl.applySelfVerifiedCap(raw, judgments);
  return [raw, final, impl.gradeAdvancesStatus(final)].join(' ');
}

const replay = performance.now();
const payload = cases.map(({ input }, index) => JSON.stringify([index, input])).join('\n') + '\n';
const model = parseRows(lake(['env', 'lean', '--run', 'Replay.lean'], payload), cases.length);

function compare(impl: typeof original) {
  return cases.flatMap(({ input, expected }, index) => {
    const lean = model[index];
    const actual = evaluate(impl, input);
    return actual !== lean || (expected && expected !== lean)
      ? [{ index, input, lean, actual, expected }] : [];
  });
}

const differences = compare(original);
console.info(JSON.stringify({ differential: 'original', total: cases.length, differences: differences.length,
  witness: differences[0], ms: Math.round(performance.now() - replay) }));
assert.equal(differences.length, 0);

if (mode === '--mutant') {
  const { default: ts } = await import('typescript');
  function load(source: string): Promise<typeof original> {
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
    });
    return import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
  }

  const source = read('../../src/lib/' + grading.file + '.ts');
  assert.deepEqual(compare(await load(source)), []);
  for (const { differential, from, to, lean, actual } of [
    { differential: 'grading', ...grading, lean: 'C C false', actual: 'A A true' },
    {
      differential: 'lateCapture', from: 'lateCaptureAdvisory ? GRADE_RULES.late_capture_cap : ', to: '',
      lean: 'A A true', actual: 'S S true',
    },
  ]) {
    assert.equal(source.split(from).length, 2);
    const changed = source.replace(from, to);
    assert.notEqual(changed, source);
    const errors = compare(await load(changed));
    const witness = errors.find(row => row.lean === lean && row.actual === actual);
    console.info(JSON.stringify({ differential, total: cases.length, differences: errors.length, witness }));
    assert.ok(witness, `No ${differential} counterexample`);
  }
}
