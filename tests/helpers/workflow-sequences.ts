import * as fc from 'fast-check';

export interface Model {
  station: 'implemented' | 'verified';
  grant: 'pending' | 'available' | 'consumed';
  grades: ('A' | 'C')[];
  evidence: boolean;
}

const enabled = {
  unauthorized: (m: Model) => m.grant === 'pending',
  grant: (m: Model) => m.grant === 'pending',
  accept: (m: Model) => m.grant === 'available',
  failEvidence: (m: Model) => m.grant === 'available',
  replay: (m: Model) => m.grant === 'consumed',
  regrade: (m: Model) => m.evidence && m.grades.at(-1) === 'A',
};

export type Operation = keyof typeof enabled;
type Exercise = (operation: Operation, expected: Model) => Promise<void>;
type Reset = () => Promise<void> | void;
type Command = fc.AsyncCommand<Model, Exercise>;

function advance(m: Model, op: Operation) {
  switch (op) {
    case 'unauthorized': break;
    case 'grant': m.grant = 'available'; break;
    case 'accept':
    case 'failEvidence':
      m.grant = 'consumed';
      m.station = 'verified';
      m.grades.push('A');
      m.evidence = op === 'accept';
      break;
    case 'replay': m.evidence = true; break;
    case 'regrade': m.grades.push('C'); break;
  }
}

export async function runWorkflow(reset: Reset, exercise: Exercise, commands: Iterable<Command>) {
  await reset();
  const model: Model = { station: 'implemented', grant: 'pending', grades: [], evidence: false };
  await fc.asyncModelRun(() => ({ model, real: exercise }), commands);
}

export function command(op: Operation): Command {
  return {
    check: enabled[op],
    async run(model, exercise) {
      advance(model, op);
      await exercise(op, model);
    },
    toString: () => op,
  };
}

interface Replay {
  seed?: number;
  path?: string;
  replayPath?: string;
}

export async function sampleWorkflow(reset: Reset, exercise: Exercise, inject = process.env.WORKFLOW_INJECT === 'grant', replay: Replay = {
  seed: Number(process.env.WORKFLOW_SEED ?? 487),
  path: process.env.WORKFLOW_PATH,
  replayPath: process.env.WORKFLOW_REPLAY,
}) {
  const executed = { unauthorized: 0, grant: 0, accept: 0, failEvidence: 0, regrade: 0, replay: 0 };
  let skipped = 0;
  const operations = Object.keys(enabled) as Operation[];
  const sequences = fc.commands([fc.constantFrom(...operations).map(command)], {
    maxCommands: 12, size: 'max', replayPath: replay.replayPath,
  });
  const result = await fc.check(fc.asyncProperty(sequences, async commands => {
    skipped += [...commands].length;
    await runWorkflow(reset, async (op, expected) => {
      skipped--;
      executed[op]++;
      await exercise(op, expected);
      if (inject && op === 'grant') throw new Error('injected grant failure');
    }, commands);
  }), { numRuns: replay.path === undefined ? 24 : 1, seed: replay.seed ?? 487,
    path: replay.path, endOnFailure: replay.path !== undefined });
  if (!result.failed) return { executed, skipped };
  if (!result.counterexample) throw new Error(fc.defaultReportMessage(result) ?? 'No workflow counterexample');
  const rendered = String(result.counterexample[0]);
  const replayPath = /replayPath="([^"]*)"/.exec(rendered)?.[1];
  if (replayPath === undefined) throw new Error(rendered, { cause: result.errorInstance });
  const { seed, counterexamplePath: path, numShrinks: shrinks } = result;
  const mutation = process.env.WORKFLOW_MUTANT;
  const mutant = mutation && /^(grading|routing|consumption)$/.test(mutation);
  const rerun = (mutant ? `WORKFLOW_MUTANT=${mutation} ` : '') + (inject ? 'WORKFLOW_INJECT=grant ' : '') + `WORKFLOW_SEED=${seed} WORKFLOW_PATH='${path}' WORKFLOW_REPLAY='${replayPath}' ` +
    'pnpm exec vitest run ' + (mutant ? '--config tests/helpers/workflow-mutants.config.ts ' : '') +
    "tests/unit/services/verify-record.service.test.ts -t 'executes every operation'";
  const failure = { seed, path, replayPath, shrinks, rerun,
    operations: rendered.split(' /*')[0]!.split(',').filter(Boolean) };
  return { failure, error: result.errorInstance, executed, skipped };
}
