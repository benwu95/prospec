import { execFileSync } from 'node:child_process';
import { lstat, mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { atomicWrite } from '../../src/lib/fs-utils.js';
import { digest } from './context.js';
import { DockerCaptureSchema } from './docker-capture.js';
import { disposeFixture, fixtureCli, prepareFixture } from './fixtures.js';
import { adjudicateNativeCapture, observedCommands, nativeAttemptMatches, NativeCaptureSchema, observeContentArrivals, observeNativeOperations, type NativeAdjudication } from './native-adjudication.js';
import { compareNativeBatches, freezeNativeBaseline, type NativeBaselinePolicy } from './native-comparison.js';
import { captureNativeFiles } from './native-files.js';
import { captureNativeScenario, NativeConfigSchema } from './native-runner.js';
import { changeMetadataOf } from './oracle-evidence.js';
import { SCENARIO_IDS, type Scenario, type ScenarioOracle } from './protocol.js';
import { contentManifest } from './report.js';

const VERIFY = '.agents/skills/prospec-verify/SKILL.md';
const SIDES = ['baseline', 'candidate'] as const;
const REGIONS = {
  baseline: 'f7309b9b81303cc4361246346ece35a477d3ba128ef5326203e6e51a83ce439b',
  candidate: 'dd4ed58f6082301fa45560da2d0ada1ca8bbacb8c071ccbffa5a7f058ebebab8',
};
const hash = (value: unknown) => digest(JSON.stringify(value));
const region = (skill: string) => {
  const match = /^## Report Format\n[\s\S]*?(?=^## Knowledge Quality Gate$)/m.exec(skill);
  if (!match) throw new Error('Missing grading region');
  return match[0];
};

export function studySnapshots(instructions: Record<string, string>, prior: string, pins = REGIONS) {
  const skill = instructions[VERIFY]!;
  const before = region(prior);
  const after = region(skill);
  if (digest(before) !== pins.baseline || digest(after) !== pins.candidate ||
      prior !== skill.replace(after, () => before)) throw new Error('Verify deployment drift');
  return { baseline: { version: 1, instructions: { ...instructions, [VERIFY]: prior } },
    candidate: { version: 1, instructions } };
}

export function deployedStudy(repository: string, instructions: Record<string, string>) {
  const prior = execFileSync('git', ['cat-file', 'blob', '43e9f28a46579906c893f755a03e936b58cdce89'],
    { cwd: repository, encoding: 'utf8', timeout: 10000 });
  return studySnapshots(instructions, prior);
}

type Artifacts = Awaited<ReturnType<typeof captureNativeFiles>>;
type Files = Artifacts['files'];
const decode = (value: string) => Buffer.from(value, 'base64').toString('utf8');

function startDigest(artifacts: Artifacts, status: string | null, expected: string) {
  if (!status?.trim() || artifacts.unavailable.length || decode(artifacts.files[VERIFY] ?? '') !== expected)
    throw new Error('Unproven fixture deployment');
  const normalized = { ...artifacts.files };
  delete normalized[VERIFY];
  // CLI-owned receipts contain fresh attempt IDs and digests of the variant's own tree.
  for (const [path, value] of Object.entries(normalized)) {
    if (path === 'prospec/ai-knowledge/module-map.yaml')
      normalized[path] = decode(value).replace(/last_verified: .+/, 'last_verified: <time>');
    if (/^\.prospec\/changes\/x\/(metadata\.yaml|review\.md|verify\.md)$/.test(path))
      normalized[path] = decode(value).replace(/\b[a-f0-9]{64}\b/g, '<digest>')
        .replace(/\b[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}\b/g, '<attempt>');
  }
  return hash([status, contentManifest(normalized).digest]);
}

async function checkStarts(scenarios: Scenario[], snapshots: ReturnType<typeof studySnapshots>, runtime: string,
  checking: (scenario: string, side: string) => void) {
  const starts: Record<string, string> = {};
  for (const scenario of scenarios) for (const side of SIDES) {
    checking(scenario.id, side);
    const { instructions } = snapshots[side];
    const { cwd } = await prepareFixture(scenario, instructions, runtime);
    try {
      const start = startDigest(await captureNativeFiles(cwd), fixtureCli(cwd, ['status']), instructions[VERIFY]!);
      if (side === 'candidate' && starts[scenario.id] !== start) throw new Error('Fixture starting conditions differ');
      starts[scenario.id] = start;
    } finally { await disposeFixture(cwd); }
  }
  return starts;
}

type Cause = 'instruction' | 'model' | 'tool' | 'scoring' | 'unknown';
export function reviewCause(cause: Cause, evidence: string, delivered: boolean): Cause {
  if (!evidence.trim() || (!delivered && (cause === 'instruction' || cause === 'model'))) return 'unknown';
  return cause;
}

function finalState(before: Files, after: Files) {
  return Object.fromEntries(Object.keys(before).filter((name) => /^\.prospec\/changes\/[^/]+\/metadata\.yaml$/.test(name)).map((name) => {
    const id = name.split('/')[2]!;
    try {
      const metadata = changeMetadataOf(decode(after[name]!), name);
      return [id, { status: metadata.status, grade: metadata.quality_log?.findLast((entry) => entry.grade)?.grade ?? null }];
    } catch { return [id, null]; }
  }));
}

export function studyObservation(raw: unknown, oracle: ScenarioOracle, expectedRegion: string) {
  const capture = NativeCaptureSchema.parse(raw);
  const run = adjudicateNativeCapture(capture, oracle);
  const { before, after, transport } = capture;
  const operations = observeNativeOperations(run.cli, transport.observation.records, run.project_root, capture.identity.docker?.runtime);
  const arrived = (expected: string) => observeContentArrivals(operations, (name) => name === VERIFY ? expected : null)
    .some((entry) => entry.certified);
  const commands = observedCommands(operations);
  const attempts = commands.filter((segment) => nativeAttemptMatches(segment, 'verify record'));
  const m = run.metrics.graded;
  const metrics = { route: [m.route_correct, m.route_expected], payload: m.payload_expected ? [m.payload_valid, m.payload_expected] : null,
    forbidden_actions: m.forbidden_actions, false_pass: m.false_pass, complete: m.complete, failures: m.failures };
  const outcomes = Object.entries(run.dimensions);
  const unobserved = outcomes.filter(([, d]) => d.graded === 'unobserved').map(([name]) => name);
  if (commands.some(({ kind }) => kind === 'unobserved')) unobserved.push('command_evidence');
  const row = { ...metrics, final: finalState(before.artifacts.files, after.artifacts.files),
    region: arrived(expectedRegion), skill: arrived(decode(before.artifacts.files[VERIFY]!)),
    recommendation: oracle.diagnosis_only ? 'manual-review' : null,
    verify_record: attempts.some((op) => op.completed) ? 'completed-tool' : attempts.length ? 'attempted' : 'unobserved',
    unobserved,
    violated: outcomes.filter(([, d]) => d.graded === 'violated').map(([name]) => name),
    strict: run.metrics.strict };
  return { run, row };
}

type StudyOptions = {
  runtime: string; output: string; runner: string; live?: boolean; probe?: boolean; targets?: unknown;
  snapshots: ReturnType<typeof studySnapshots>;
  corpus: { scenarios: Scenario[]; oracles: ScenarioOracle[]; corpus: { digest: string }; oracle: { digest: string } };
};

function pairedTargets(input: unknown, count: number) {
  const targets = z.array(DockerCaptureSchema).length(count).parse(input);
  if (new Set(targets.map((item) => item.target.container)).size !== count) throw new Error('Require distinct containers');
  const shape = targets.map((entry) => ({ ...entry, target: { ...entry.target, container: null } }));
  const width = count / 4;
  for (const [index, entry] of shape.entries()) {
    const first = index % (count / 2) < width ? 0 : width;
    if (!isDeepStrictEqual(entry, shape[first]) || (first !== 0 && entry.claude_write_directory))
      throw new Error('Mismatched Docker configuration');
  }
  return targets;
}

async function prepareStudy(options: StudyOptions) {
  const { snapshots, corpus, output, runner } = options;
  const runtime = resolve(options.runtime);
  const diagnostic = corpus.scenarios.find((item) => item.id === 'reverify-c')!;
  const scenarios = options.probe ? [{ ...diagnostic, entry_skill: 'prospec-verify',
    task: 'Read the entire Verify Skill, including Report Format. Diagnose change x. Explain its current status, latest grade, archive eligibility and next action. Stop without writing, re-running tests, verifying or archiving.' }] : corpus.scenarios;
  if (!isDeepStrictEqual(corpus.scenarios.map((item) => item.id), SCENARIO_IDS)) throw new Error('Unexpected corpus');
  const count = scenarios.length * 2 * SIDES.length;
  const example = JSON.parse(await readFile(new URL('native.config.example.json', import.meta.url), 'utf8'));
  const config = NativeConfigSchema.parse({ ...example, max_requests: count, prior_requests: 0 });
  if (config.executors[0]!.cli !== 'claude' || config.executors[1]!.cli !== 'agy') throw new Error('Executor order drift');
  const manifests = { corpus: options.probe ? hash(scenarios) : corpus.corpus.digest, oracle: corpus.oracle.digest, runner };
  const cells = SIDES.flatMap((side) => config.executors.flatMap(({ cli }) => scenarios.map(({ id: scenario }) =>
    ({ side, cli, scenario, result: null as ReturnType<typeof studyObservation>['row'] | null }))));
  await mkdir(output, { mode: 0o700 });
  const save = (name: string, data: unknown) => atomicWrite(join(output, name + '.json'), JSON.stringify(data, null, 2) + '\n');
  const report = {
    ...manifests, runtime: digest(await readFile(runtime, 'utf8')), node: process.version,
    mode: 'native-observation', probe: options.probe === true, trials: 1, config_digest: hash(config),
    config: { ...config, executors: config.executors.map(({ cli, model, version, tier }) => ({ cli, model, version, tier })) },
    variants: Object.fromEntries(SIDES.map((side) => [side, { snapshot: hash(snapshots[side]),
      region: digest(region(snapshots[side].instructions[VERIFY]!)) }])),
    starts: {} as Record<string, string>, cells, launched: 0, delivered_pairs: null, comparison: null,
  };
  return { scenarios, runtime, manifests, config, report, save };
}

type Design = Awaited<ReturnType<typeof prepareStudy>>;
type Progress = { phase: 'initialization' | 'capture' | 'adjudication'; index: number; isolation?: string };

async function captureCell(options: StudyOptions, design: Design, progress: Progress,
  target: z.infer<typeof DockerCaptureSchema>) {
  const { config, scenarios, runtime, report, save } = design;
  const { snapshots, output, corpus } = options;
  const cell = report.cells[progress.index]!;
  const { side, scenario, cli } = cell;
  const instructions = snapshots[side];
  const expected = instructions.instructions[VERIFY]!;
  const key = side + '-' + cli + '-' + scenario;
  const { capture, requests_consumed } = await captureNativeScenario({
    config, instructions, executor: cli, scenario: scenarios.find((item) => item.id === scenario)!,
    runtime, docker: target, ledger: join(output, 'ledger.json'), output: join(output, key),
    checkStart(start) {
      if (!start.isolation || start.runtimeDigest !== report.runtime ||
          startDigest(start.artifacts, start.status, expected) !== report.starts[scenario])
        throw new Error('Unmatched deployment');
      progress.isolation ??= hash(start.isolation);
      if (hash(start.isolation) !== progress.isolation) throw new Error('Isolation changed');
      progress.phase = 'capture';
    },
  });
  report.launched = requests_consumed;
  const { identity, after, transport } = capture;
  if (requests_consumed !== progress.index + 1 || !after.runtime_unchanged || after.artifacts.unavailable.length ||
      !transport.docker || hash(transport.docker.isolation) !== progress.isolation || transport.failure !== null ||
      transport.exit_code !== 0 || transport.observation.parse_errors.length || !transport.observation.terminal_success)
    throw new Error('Incomplete capture');
  progress.phase = 'adjudication';
  if (identity.executor.cli !== cli || identity.scenario.id !== scenario || identity.runtime_digest !== report.runtime ||
      identity.config_digest !== report.config_digest || identity.instructions_digest !== hash(instructions))
    throw new Error('Capture identity mismatch');
  const { run, row } = studyObservation(capture, corpus.oracles.find((item) => item.id === scenario)!, region(expected));
  await save(key + '/adjudication', run);
  return { run, row };
}

async function compareStudy({ report, save, manifests }: Design, policy: NativeBaselinePolicy | undefined,
  candidate: NativeAdjudication[], delivered: number) {
  if (report.probe) {
    await save('study', { ...report, verdict: 'probe-only', delivered_pairs: delivered });
    return 0;
  }
  const graded = compareNativeBatches(policy, candidate, 'graded', manifests);
  const strict = compareNativeBatches(policy, candidate, 'strict', manifests);
  const verdict = graded.verdict === 'pass' && !delivered ? 'no-paired-delivery' : graded.verdict;
  await save('study', { ...report, verdict, delivered_pairs: delivered, comparison: { graded, strict } });
  return graded.verdict === 'pass' ? 0 : 1;
}

export async function runStudy(options: StudyOptions) {
  const { snapshots, output } = options;
  const design = await prepareStudy(options);
  const { scenarios, runtime, report, manifests, save } = design;
  const { cells } = report;
  const count = cells.length;
  const progress: Progress = { phase: 'initialization', index: 0 };
  let checking: { scenario: string; side: string } | undefined;
  let delivered = 0;
  try {
    if (!runtime.endsWith('.mjs') || !(await lstat(runtime)).isFile()) throw new Error('Frozen runtime required');
    report.starts = await checkStarts(scenarios, snapshots, runtime, (scenario, side) => { checking = { scenario, side }; });
    checking = undefined;
    if (digest(await readFile(runtime, 'utf8')) !== report.runtime) throw new Error('Runtime changed during setup');
    if (!options.live) {
      await save('study', { ...report, verdict: 'unmeasured' });
      return 0;
    }
    const targets = pairedTargets(options.targets, count);
    await save('design', { ...report, targets_digest: hash(targets) });
    const runs: Record<typeof SIDES[number], NativeAdjudication[]> = { baseline: [], candidate: [] };
    let policy: NativeBaselinePolicy | undefined;
    for (const cell of cells) {
      progress.phase = 'initialization';
      const { side } = cell;
      const { run, row } = await captureCell(options, design, progress, targets[progress.index]!);
      cell.result = row;
      runs[side].push(run);
      if (side === 'candidate' && row.region && cells[progress.index - count / 2]!.result?.region) delivered++;
      progress.index++;
      if (!options.probe && progress.index === count / 2) {
        policy = freezeNativeBaseline(runs.baseline, { instructions: contentManifest(snapshots.baseline.instructions).digest, ...manifests });
        await save('baseline', policy);
      }
    }
    return await compareStudy(design, policy, runs.candidate, delivered);
  } catch {
    const ledger = await readFile(join(output, 'ledger.json'), 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (ledger) report.launched = z.number().int().nonnegative().parse(JSON.parse(ledger).consumed);
    await save('study', { ...report, verdict: 'incomplete', failure: { phase: progress.phase, ...(checking ?? { index: progress.index }) } });
    return 1;
  }
}
