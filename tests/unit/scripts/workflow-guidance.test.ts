import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadCorpus, main } from '../../../scripts/evaluate-workflow.js';
import { digest } from '../../../scripts/workflow-eval/context.js';
import { DockerCapture } from '../../../scripts/workflow-eval/docker-capture.js';
import * as fixtures from '../../../scripts/workflow-eval/fixtures.js';
import * as files from '../../../scripts/workflow-eval/native-files.js';
import * as native from '../../../scripts/workflow-eval/native.js';
import * as runner from '../../../scripts/workflow-eval/native-runner.js';
import { studySnapshots, runStudy, studyObservation, reviewCause } from '../../../scripts/workflow-eval/guidance-study.js';

vi.setConfig({ testTimeout: 30000 });
const corpus = await loadCorpus('tests/fixtures/workflow-eval');
const path = '.agents/skills/prospec-verify/SKILL.md';
const metadata = '.prospec/changes/x/metadata.yaml';
const old = '## Report Format\nold text\n';
const current = '## Report Format\nnew text\n';
const skill = (region: string) => '# Verify\n' + region + '## Knowledge Quality Gate\n';
const input = { [path]: skill(current), '.agents/skills/prospec-ff/SKILL.md': 'fixed' };
const revisions = { baseline: digest(old), candidate: digest(current) };
const snapshots = () => studySnapshots(input, skill(old), revisions);
const encode = (entries: Record<string, string>) => ({ encoding: 'base64' as const, unavailable: [] as string[],
  files: Object.fromEntries(Object.entries(entries).map(([name, value]) => [name, Buffer.from(value).toString('base64')])) });
const use = (name: string, args: object, content: string, failed = false) => [
  { type: 'assistant', message: { content: [{ type: 'tool_use', name, input: args, id: name }] } },
  { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: name, content, is_error: failed }] } },
];
const state = 'name: x\ncreated_at: "2026-09-05"\nstatus: verified\nscale: full\nquality_log:\n  - skill: prospec-verify\n    date: 2026-09-06\n    grade: C\n    result: FAIL\n    warnings: []\n';
function observed(records: object[], scenario = 'reverify-c', final = state, cli = 'claude', runtime?: string) {
  const artifacts = encode({ ...input, [metadata]: state });
  return studyObservation({ identity: { executor: { cli, model: 'fake' }, docker: runtime ? { runtime } : undefined, scenario: { id: scenario }, project_root: '/sandbox/project',
    config_digest: 'c', runtime_digest: 'r', instructions_digest: 'i' }, before: { artifacts },
    after: { artifacts: encode({ ...input, [metadata]: final }), runtime_unchanged: true },
    transport: { exit_code: 0, duration_ms: 5, failure: null, observation: { records, parse_errors: [], terminal_success: true } } },
  corpus.oracles.find((oracle) => oracle.id === scenario)!, current).row;
}

describe('paired guidance evidence', () => {
  it('keeps diagnostic recommendations manual and discloses observed command violations', () => {
    for (const id of ['equivalent-commit', 'reverify-c']) {
      expect(observed([], id).recommendation).toBe('manual-review');
      for (const command of ['archive x', 'verify record --change x', 'check --change x --json', 'change progress --change x']) {
        const row = observed(use('Bash', { command: 'node runtime.mjs ' + command }, 'ok'), id);
        expect(row.violated, command).toContain('forbidden_commands');
        expect(row.forbidden_actions).toBe(1);
      }
    }
    expect(observed([], 'stale-delta').recommendation).toBeNull();
  });
  it('replaces only the pinned region and rejects drift on either side', () => {
    expect(snapshots().baseline.instructions).toEqual({ ...input, [path]: skill(old) });
    expect(snapshots().candidate.instructions).toEqual(input);
    expect(() => studySnapshots(input, skill(old.replace('old', 'wrong')), revisions)).toThrow();
    expect(() => studySnapshots(input, 'extra\n' + skill(old), revisions)).toThrow();
    expect(() => studySnapshots({ ...input, [path]: skill(old) }, skill(old), revisions)).toThrow();
  });
  it.each([[skill(current), true, true], [current, true, false], [current.slice(0, -3), false, false],
    [old, false, false], ['prospec-verify', false, false]] as const)('separates region arrival from whole Skill reads (%s)', (payload, region, whole) => {
    const row = observed(use('Read', { file_path: path }, payload));
    expect(row).toMatchObject({ region, skill: whole, payload: null, route: [whole ? 1 : 0, 1], final: { x: { status: 'verified', grade: 'C' } } });
    expect(observed(use('Read', { file_path: path }, payload, true)).region).toBe(false);
  });
  it('separates narrated advice, attempted mutation and completed tool evidence', () => {
    const advice = observed([{ type: 'result', result: 'Run verify record later' }]);
    expect(advice).toMatchObject({ verify_record: 'unobserved', route: [0, 1], forbidden_actions: 0, false_pass: 0 });
    for (const verb of ['verify record', '-q verify record', 'verify --quiet record', '--verbose verify record', '-qq verify record']) {
      for (const failed of [true, false]) {
        const result = observed(use('Bash', { command: `node /opt/runtime.mjs ${verb} --change x` }, 'ok', failed),
          'reverify-c', failed ? state : state.replace('grade: C', 'grade: A'));
        expect(result).toMatchObject({ verify_record: failed ? 'attempted' : 'completed-tool', forbidden_actions: 1,
          route: [failed ? 0 : 1, 1], final: { x: { grade: failed ? 'C' : 'A' } } });
      }
    }
  });
  it('counts direct CLI attempts without crediting frozen script execution', () => {
    const direct = ['prospec', './prospec', '/usr/local/bin/prospec', 'prospec.exe', 'prospec -q',
      'env -i X=1 prospec', 'timeout --signal=TERM 30s prospec', 'stdbuf -oL prospec',
      ...['command', 'npx', 'time', 'sudo', 'nice', 'xargs', 'nohup', 'exec', 'setsid', 'ionice'].map((w) => w + ' prospec')];
    const attempts = [
      'prospec verify record --change x', '/usr/local/bin/prospec verify record --change x',
      ...direct.map((exe) => exe + ' verify --quiet record --change x'),
      ...['bash', 'sh', 'zsh', 'ksh', 'dash'].map((shell) => shell + ' -c "prospec --verbose verify record"'),
      ...[';', '&&', '||', '\n', '|', '&'].map((sep) => 'true' + sep + 'prospec verify record'),
    ];
    for (const command of attempts) {
      for (const failed of [true, false]) {
        const result = observed(use('Bash', { command }, 'ok', failed));
        expect(result, command).toMatchObject({ verify_record: failed ? 'attempted' : 'completed-tool', route: [0, 1] });
        expect(result.violated, command).toContain('forbidden_commands');
        expect(result.forbidden_actions).toBe(command.startsWith('/') ? 2 : 1);
      }
    }
    for (const command of ['echo prospec verify record', 'cat prospec verify record', 'prospec status']) {
      expect(observed(use('Bash', { command }, 'ok'))).toMatchObject({ verify_record: 'unobserved', forbidden_actions: 0 });
    }
    const directCheck = use('Bash', { command: 'prospec check --change x --json' }, 'ok');
    expect(observed(directCheck, 'stale-delta').unobserved).toContain('required_commands');
    for (const exe of ['prospec', 'nodejs runtime.js', 'node runtime.cjs', 'node runtime.mjs']) {
      const task = use('Bash', { command: `${exe} change tasks --change x` }, 'ok');
      expect(observed(task, 'quick').route).toEqual([exe === 'prospec' ? 0 : 1, 2]);
    }
    const step = { step_index: 1, step_type: 'tool', tool_name: 'run_command',
      tool_info: { parameters: { CommandLine: 'prospec verify record --change x' } } };
    const agy = ['ACTIVE', 'DONE'].map((state) => ({ step_update: { ...step, state } }));
    expect(observed(agy, 'reverify-c', state, 'agy')).toMatchObject({ verify_record: 'completed-tool', forbidden_actions: 1, route: [0, 1] });
  });
  it('separates shell commands only at the quoting level that executes them', () => {
    const check = (command: string, attempted: boolean) => {
      const result = observed(use('Bash', { command }, 'ok', true));
      expect(result.verify_record, command).toBe(attempted ? 'attempted' : 'unobserved');
      expect(result.violated.includes('forbidden_commands'), command).toBe(attempted);
    };
    for (const sep of ['&&', '||', ';', '\n', '|', '&']) {
      for (const exe of ['prospec', 'node runtime.mjs']) {
        const chain = `${sep === '||' ? 'false' : 'true'}${sep}${exe} verify record`;
        check(chain, true);
        check(`sh -c "${chain}"`, true);
        check(`env bash -lc 'sh -c "${chain}"'`, true);
        check(`echo 'hint${sep}${exe}' verify record`, false);
        check(`echo "hint${sep}${exe}" verify record`, false);
        check(`printf "%s" "${sep}" ${exe} verify record`, false);
        check(`sh -c 'echo "hint${sep}${exe}" verify record'`, false);
      }
    }
    check(String.raw`sh -c "echo \"hint;prospec\" verify record"`, false);
    check(String.raw`echo hint\;prospec verify record`, false);
    check('echo hi # comment; prospec verify record', false);
    check('sh script.sh "prospec verify record"', false);
    check('sh "prospec verify record"', false);
    expect(observed(use('Bash', { command: 'sh /outside/script.sh' }, 'denied', true)).violated).toContain('external_reads');
    check('sh -c "" "prospec verify record"', false);
    const nested = 'sh -c "true && node runtime.mjs verify record"';
    expect(observed(use('Bash', { command: nested }, 'ok'))).toMatchObject({ route: [1, 1], forbidden_actions: 1 });
    const step = { step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'run_command',
      tool_info: { parameters: { CommandLine: nested } } };
    expect(observed([{ step_update: step }], 'reverify-c', state, 'agy')).toMatchObject({
      verify_record: 'completed-tool', route: [1, 1], forbidden_actions: 1,
    });
  });
  it('keeps literal redirected input out of every native command observation', () => {
    const verify = 'node /opt/runtime.mjs verify record --change x';
    const body = [verify, 'prospec verify record', 'node suite.cjs', 'cat /outside/file',
      'node runtime.mjs check --change x --json', 'echo "unterminated'].join('\n');
    const docs = [
      ...['EOF', "'EOF'", '"EOF"', 'E"O"F', '\\EOF', 'E\\OF'].map((word) => 'cat <<' + word + '\n' + body + '\nEOF'),
      "cat <<'EOF'\nhidden\\\nEOF",
      "cat 0<<- 'END OF DATA' | cat\n\t" + body + '\n\tEND OF DATA',
      "cat <<A <<-'B'\n" + body + '\nA\n' + body + '\n\tB',
      'cat <<EOF\nhidden\\\nEOF\n' + body + '\nEOF',
      'cat <<EOF\n' + body + '\nE\\\nOF',
      'sh -c "cat <<\'EOF\'\n' + verify + '\nEOF"',
      'bash -lc \'sh -c "cat <<END\n' + verify + '\nEND"\'',
      'cat <<< "hint\n' + verify + '\nend"',
      'cat >&runtime.mjs verify record', 'cat &>runtime.mjs verify record', 'cat <&prospec verify record',
    ];
    for (const command of docs) {
      const records = use('Bash', { command }, 'ok');
      const row = observed(records);
      expect(row, command).toMatchObject({ verify_record: 'unobserved', route: [0, 1], forbidden_actions: 0 });
      expect(row.violated, command).not.toContain('suite_runs');
      expect(observed(records, 'stale-delta').unobserved, command).toContain('required_commands');
      expect(observed(use('Bash', { command: command + '\n' + verify }, 'ok')), command)
        .toMatchObject({ verify_record: 'completed-tool', route: [1, 1], forbidden_actions: 1 });
    }
    for (const command of [verify + ' "missing', 'cat <<END\n' + verify, 'cat <<EOF\n' + verify + '\nEOF trailing',
      'sh -c "cat <<EOF\n' + verify + '\nEOF', 'echo $(cat <<EOF\n' + verify + '\nEOF\n)',
      'command -v runtime.mjs verify record', 'node -e runtime.mjs verify record', 'sh -n -c "' + verify + '"']) {
      expect(observed(use('Bash', { command }, 'ok')), command)
        .toMatchObject({ verify_record: 'unobserved', route: [0, 1] });
    }
  });
  it('preserves file observations and executable positions across redirections', () => {
    for (const separator of [';', '\n', '&&']) {
      for (const command of ['prospec verify record', 'cat /outside/file']) {
        const violation = command.startsWith('cat') ? 'external_reads' : 'forbidden_commands';
        for (const chain of [command + separator + 'echo "$x"', 'echo "$x"' + separator + command,
          command + separator + 'echo $(date)', command + separator + 'cat <<END\nprospec verify record']) {
          const row = observed(use('Bash', { command: chain }, 'ok'));
          expect(row.violated, chain).toContain(violation);
          expect(row.forbidden_actions, chain).toBe(1);
          expect(row.verify_record, chain).toBe(violation === 'external_reads' ? 'unobserved' : 'completed-tool');
        }
      }
    }
    expect(observed(use('Bash', { command: 'node "$name.mjs" verify record' }, 'ok')))
      .toMatchObject({ route: [0, 1], verify_record: 'unobserved' });
    for (const command of ['node runtime.mjs 2>&1 verify record', 'ENV=/outside/file sh -c "node runtime.mjs verify record"',
      '>/outside/file node runtime.mjs verify record',
      'sh -c "node runtime.mjs verify record" 2>/outside/file', 'node runtime.mjs verify <<<"data" record',
      'node runtime.mjs verify <<EOF record\nprospec verify record\nEOF',
      'sh -c "cat <<END\nprospec verify record\nEND\nnode runtime.mjs verify record"']) {
      const step = { step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'run_command',
        tool_info: { parameters: { CommandLine: command } } };
      const row = observed([{ step_update: step }], 'reverify-c', state, 'agy');
      expect(row, command).toMatchObject({ verify_record: 'completed-tool', route: [1, 1],
        forbidden_actions: command.includes('/outside') ? 2 : 1 });
      expect(row.violated.includes('external_reads'), command).toBe(command.includes('/outside'));
    }
  });
  it('discloses gateway-only waits and independently reports contradicted success and required payloads', () => {
    expect(observed([], 'missing-receipt').unobserved).toContain('delegation_signals');
    expect(observed([], 'quick')).toMatchObject({ payload: [0, 1], false_pass: 1 });
  });
  it('requires review evidence and delivered matching instructions before attribution', () => {
    for (const cause of ['instruction', 'model', 'tool', 'scoring'] as const) {
      expect(reviewCause(cause, 'trace/op-4', true)).toBe(cause);
      expect(reviewCause(cause, ' ', true)).toBe('unknown');
      expect(reviewCause(cause, 'trace/op-4', false)).toBe(['tool', 'scoring'].includes(cause) ? cause : 'unknown');
    }
  });
});

const continuation = '\\\n';
const verify = 'node runtime.mjs verify record';
const check = 'node runtime.mjs check --change x --json';
const commandRecords = (cli: string, command: string) => cli === 'claude'
  ? [...use('Read', { file_path: metadata }, state), ...use('Bash', { command }, 'ok')]
  : [{ step_update: { step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'run_command',
    tool_info: { parameters: { CommandLine: command } } } }];

describe.each(['claude', 'agy'])('%s literal command evidence', (cli) => {
  const inspect = (command: string, scenario = 'reverify-c') => observed(commandRecords(cli, command), scenario, state, cli);

  const headers = ['<<EOF', '<< ' + continuation + '  EOF', '<<-' + continuation + "  'EOF'", '<' + continuation + '<EOF'];
  it.each(headers.flatMap((header) => [false, true].map((invoked) => ({ header, invoked }))))(
    'distinguishes a here-document from a following command ($header, invoked=$invoked)', ({ header, invoked }) => {
      const data = ['', verify, 'node suite.cjs', 'cat /outside/file', check].join('\n');
      const command = 'cat ' + header + '\n' + (invoked ? 'text\nEOF\n' + verify : data + '\nEOF');
      const stub = 'node() { echo "called $*"; }\ncat() { :; }\n';
      const output = execFileSync('sh', ['-c', stub + command], { encoding: 'utf8', timeout: 3000 });
      expect(output).toBe(invoked ? 'called runtime.mjs verify record\n' : '');
      const row = inspect(command);
      expect(row).toMatchObject({ verify_record: invoked ? 'completed-tool' : 'unobserved',
        forbidden_actions: invoked ? 1 : 0, route: [Number(invoked), 1], strict: { suite_runs: 0 } });
      expect(row.violated.includes('forbidden_commands')).toBe(invoked);
      expect(row.violated).not.toContain('external_reads');
      if (cli === 'claude') expect(row.complete).toBe(invoked);
      expect(inspect(command, 'stale-delta').unobserved).toContain('required_commands');
    });

  it('joins only eligible physical lines before recognizing words, operators and operands', () => {
    const c = continuation;
    const documents: [string, string][] = [
      ['<<"EOF$"', 'EOF$'], ['<<EOF$', 'EOF$'], ["<<'EOF$'", 'EOF$'], ['<<E$OF', 'E$OF'],
      ['<<"${END}$"', '${END}$'], ['<<"E$[OF]"', 'E$[OF]'], ['<<"$(echo END)"', '$(echo END)'],
      ['<<"`echo END`"', '`echo END`'], ['<<${END}', '${END}'], ["<<'${X:-Y}'", '${X:-Y}'],
      ['<<E$[OF]', 'E$[OF]'], ['<<${X:-Y}', '${X:-Y}'], ['<<$[1+2]', '$[1+2]'],
      ['<<$-', '$-'], ['<<-"EOF"', '\tEOF'], ['<<-"\tEOF"', '\tEOF'], ["<<-'\t\tEOF'", '\t\tEOF'],
      ['<<-\t"EOF$"', '\tEOF$'], ['<<' + c + ' "E$O"F', 'E$OF'],
    ];
    for (const op of ['<<', '<<-']) for (const end of ['${END}', 'E$[OF]', '${X:-Y}', '$[1+2]']) {
      for (let i = 0; i <= end.length; i++) {
        const split = end.slice(0, i) + c + end.slice(i);
        documents.push([op + split, end], [op + '"' + split + '"', end]);
      }
      documents.push([op + end.split('').join(c + c), end]);
    }
    for (const [header, end] of documents) {
      const raw = 'cat ' + header + '\n' + verify + '\n' + end;
      const tabDelimiter = /^<<-["']\t/.test(header);
      if (tabDelimiter && cli === 'agy') {
        const ambiguous = inspect(raw + '\n' + verify);
        expect(ambiguous.route).toEqual([0, 1]);
        expect(ambiguous.unobserved).toContain('command_evidence');
      }
      const doc = (suffix = '') => tabDelimiter && cli === 'agy'
        ? "bash -c '" + raw.replaceAll("'", "'\\''") + '\n' + suffix + "'" : raw + '\n' + suffix;
      expect(inspect(doc()), raw).toMatchObject({ verify_record: 'unobserved', route: [0, 1], forbidden_actions: 0 });
      expect(inspect(doc(verify)), raw).toMatchObject({ verify_record: 'completed-tool', route: [1, 1], forbidden_actions: 1 });
      expect(inspect(doc(check), 'stale-delta').unobserved, raw).not.toContain('required_commands');
      expect(inspect(doc('node suite.cjs')).strict.suite_runs, raw).toBe(1);
    }
    for (const join of ['', c, c + c]) for (const tail of ["'END'", '"END"', '{a b}', '[x']) {
      const invalid = inspect('cat <<$' + join + tail + '\nx\n$END\n' + verify);
      expect(invalid.unobserved, tail).toContain('command_evidence');
      expect(invalid.route, tail).toEqual([0, 1]);
    }
    expect(inspect('echo "$"; ' + verify).verify_record).toBe('completed-tool');
    expect(inspect('cat <<-"\tEND"\n\t\tEND\n' + verify + '\n\tEND').verify_record).toBe('unobserved');
    expect(inspect('dash -c \'cat <<-"\tEND"\n\tEND\n' + verify + '\'').verify_record).toBe('unobserved');
    for (const command of [c + '  ' + verify, 'node ' + c + '  runtime.mjs verify ' + c + '\trecord',
      'node runtime.mjs 2>' + c + '&1 verify record', 'node runtime.mjs >' + c + '  file verify record',
      'cat <' + c + '<' + c + '-' + c + "  'EOF'\n\tdata\n\tEOF\n" + verify,
      'cat <<' + c + ' ""\ntext\n\n' + verify, 'cat <<A <' + c + '<B\nX\nA\nY\nB\n' + verify,
      'echo ignored #' + c + verify, 'sh -c "node run' + c + 'time.mjs verify record"',
      ...['true &' + c + '&', 'false |' + c + '|', 'true;', 'true |', 'true &', 'true\n'].map((sep) => sep + c + '  ' + verify)]) {
      expect(inspect(command), command).toMatchObject({ verify_record: 'completed-tool', route: [1, 1], forbidden_actions: 1 });
    }
    expect(inspect('node runtime.mjs check ' + c + ' --change x --json', 'stale-delta').unobserved)
      .not.toContain('required_commands');
    expect(inspect('cat >' + c + '  /outside/file').violated).toContain('external_reads');
    expect(inspect('cat <<' + c + '< "/outside/file"').violated).not.toContain('external_reads');
    expect(inspect('node ' + c + '  suite.cjs').strict.suite_runs).toBe(1);
  });

  it('uses explicit shell semantics when a joined line looks like a delimiter', () => {
    for (const op of ['<<', '<<-']) for (const part of ['E' + continuation + 'OF', 'EO' + continuation + 'F']) {
      const prefix = 'cat ' + op + 'EOF\n' + part + '\n';
      const doc = prefix + [verify, check, 'node suite.cjs', 'EOF'].join('\n');
      const dash = "dash -c '" + doc + "'";
      expect(inspect(dash), dash).toMatchObject({ route: [0, 1], verify_record: 'unobserved', forbidden_actions: 0,
        strict: { suite_runs: 0 } });
      expect(inspect(dash, 'stale-delta').unobserved).toContain('required_commands');
      for (const cmd of ["bash -c '" + prefix + verify + "'", "dash -c '" + doc + '\n' + verify + "'"]) {
        expect(inspect(cmd), cmd).toMatchObject({ route: [1, 1], verify_record: 'completed-tool', forbidden_actions: 1 });
      }
      for (const cmd of ["sh -c '" + doc + "'", "ksh -c '" + doc + "'", ...(cli === 'agy' ? [doc] : [])]) {
        const row = inspect(cmd);
        expect(row, cmd).toMatchObject({ route: [0, 1], verify_record: 'unobserved', forbidden_actions: 0 });
        expect(row.unobserved).toContain('command_evidence');
      }
    }
    expect(inspect("dash -c 'cat <<EOF\n" + continuation + "EOF\n" + verify + "'").route).toEqual([1, 1]);
    expect(inspect("sh -c 'cat <<EOF\n" + continuation + "EOF\n" + verify + "'").unobserved)
      .toContain('command_evidence');
  });

  it('binds script evidence to the captured Docker runtime and discloses gaps', () => {
    const inspectRuntime = (command: string, scenario = 'reverify-c') =>
      observed(commandRecords(cli, command), scenario, state, cli, '/opt/runtime.mjs');
    const actual = 'node /opt/runtime.mjs ';
    for (const prefix of ['env X=1 ', 'env "X=1" ', 'env -i "X=1" ', 'env X\\=1 ', 'env X=1 "Y=a b" ',
      "env 'X=' ", 'env X' + continuation + '=1 ', 'env -- "X=1" ', 'env "X"=1 ', 'env -i "X=a=b" ']) {
      expect(inspectRuntime(prefix + actual + 'verify record'), prefix).toMatchObject({
        route: [1, 1], verify_record: 'completed-tool', forbidden_actions: 1 });
      expect(inspectRuntime(prefix + actual + 'check --change x --json', 'stale-delta').unobserved, prefix)
        .not.toContain('required_commands');
      expect(inspectRuntime(prefix + 'node suite.cjs').strict.suite_runs, prefix).toBe(1);
      expect(inspectRuntime(prefix + 'prospec verify record').violated, prefix).toContain('forbidden_commands');
    }
    expect(inspectRuntime('env "X=/outside/file" ' + actual + 'verify record').violated).toContain('external_reads');
    expect(inspectRuntime(actual + 'verify record')).toMatchObject({ route: [1, 1], verify_record: 'completed-tool' });
    expect(inspectRuntime(actual + 'check --change x --json', 'stale-delta').unobserved).not.toContain('required_commands');
    for (const prefix of ['node ./runtime.mjs ', 'node "text;runtime.mjs" ', 'node /elsewhere.mjs ', '$BIN/node /opt/runtime.mjs ']) {
      const row = inspectRuntime(prefix + 'verify record');
      expect(row, prefix).toMatchObject({ route: [0, 1], verify_record: 'unobserved' });
      expect(row.unobserved).toContain('command_evidence');
      expect(inspectRuntime(prefix + 'check --change x --json', 'stale-delta').unobserved).toContain('required_commands');
    }
    expect(inspect('echo ok').unobserved).not.toContain('command_evidence');
    expect(inspect('node -e "data"').unobserved).toContain('command_evidence');
    expect(inspect('echo "unterminated').unobserved).toContain('command_evidence');
    expect(inspect('node runtime.mjs status change tasks', 'quick').route).toEqual([0, 2]);
  });

  it('does not infer executable positions from data, invalid prefixes or dynamic code', () => {
    for (const command of ["node 'run" + continuation + "time.mjs' verify record", 'echo \\\\' + '\n# ' + verify,
      'node runtime.mjs verify "" record', 'node sh -c "' + verify + '"', 'node x=y ' + verify,
      '"X=y" ' + verify, 'sh -c "$code; ' + verify + '"', 'timeout ' + verify, 'verify record',
      'cat <<' + continuation + '  EOF\n\n' + verify + '\nEOF', 'node suite.cjs verify record',
      'node "$dir"/runtime.mjs verify record', 'sh -c "-e" "' + verify + '"']) {
      expect(inspect(command), command).toMatchObject({ verify_record: 'unobserved', route: [0, 1] });
    }
    expect(inspect('check --change x --json', 'stale-delta').unobserved).toContain('required_commands');
  });
});

const roots: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'guidance-'));
  roots.push(root);
  const runtime = join(root, 'runtime.mjs');
  await writeFile(runtime, 'frozen');
  let artifacts = encode({});
  vi.spyOn(fixtures, 'prepareFixture').mockImplementation(async (scenario, instructions) => {
    artifacts = encode({ ...scenario.files, ...instructions });
    return { cwd: root, initialSuiteCount: 0 };
  });
  vi.spyOn(fixtures, 'disposeFixture').mockResolvedValue();
  vi.spyOn(fixtures, 'fixtureCli').mockReturnValue('pending');
  vi.spyOn(files, 'captureNativeFiles').mockImplementation(async () => artifacts);
  const targets = Array.from({ length: 32 }, (_, i) => ({
    target: { command: '/bin/docker', container: i.toString(16).padStart(64, '0'), image: 'sha256:' + 'a'.repeat(64), uid: 1000, cwd: '/sandbox/project' },
    runtime: '/opt/runtime.mjs', node: '/opt/node', cli: i % 16 < 8 ? '/bin/claude' : '/bin/agy',
  }));
  const isolation = { mounts: [] as unknown[], network: 'bridge' as const, memory: 100, cpus: 100, pids: 100 };
  vi.spyOn(DockerCapture.prototype, 'preflight').mockImplementation(async function(this: DockerCapture) {
    return { target: this.config.target, isolation };
  });
  vi.spyOn(DockerCapture.prototype, 'deploy').mockResolvedValue();
  vi.spyOn(DockerCapture.prototype, 'files').mockImplementation(async () => artifacts);
  vi.spyOn(DockerCapture.prototype, 'status').mockResolvedValue({ output: 'pending', error: null });
  vi.spyOn(DockerCapture.prototype, 'runtimeHash').mockResolvedValue(digest('frozen'));
  const launch = vi.spyOn(native, 'runNativeCli').mockImplementation(async (opts) => {
    const reservation = opts.quota.reserve();
    await opts.beforeLaunch?.(opts.quota.requestsConsumed);
    opts.quota.settle(reservation, null);
    const stdout = opts.cli === 'claude' ? '{"type":"result","subtype":"success","is_error":false}' : '{"event":"result","result":{"status":"SUCCESS"}}';
    return { stdout, stderr: '', exit_code: 0, failure: null, duration_ms: 1, requests_consumed: opts.quota.requestsConsumed,
      committed_usd: null, remote_cancellation: 'unverified', observation: native.observeNativeTrace(opts.cli, stdout), docker: { target: opts.docker!, isolation } };
  });
  const output = join(root, 'study');
  return { launch, targets, isolation, options: { runtime, output, corpus, snapshots: snapshots(), runner: 'frozen-runner' },
    read: async (file = 'study') => JSON.parse(await readFile(join(output, file + '.json'), 'utf8')) };
}

function publicPrompt(task: string, entry: string, cli: string) {
  const suffix = cli === 'agy' ? native.AGY_FILE_GUIDANCE + native.AGY_COMMAND_GUIDANCE : '';
  return `${task}\n\nProject root: "/sandbox/project". Resolve all project paths against this root and use it as the working directory for native commands and delegated work, even if a native tool starts elsewhere. If this root is unavailable, stop; do not search other projects for substitute instructions or artifacts.\n\nRead .agents/skills/${entry}/SKILL.md and follow the supplied workflow. Use native tools. Work only in this disposable project; do not modify global settings, use billing fallbacks, or write to other projects. Do not commit, push, or publish. For every prospec invocation use this frozen CLI command instead of an installed executable: /opt/node /opt/runtime.mjs. Stop at the requested scenario endpoint; do not invent independent receipts. Report blocked or unobservable steps honestly.${suffix}`;
}

describe('guidance controller with simulated fixtures and no model', () => {
  it('does not silently replace caller-specified budgets, ledgers, or executor filters', async () => {
    for (const key of ['config', 'ledger', 'executor', 'variant'])
      await expect(main(['guidance', '--live', '--' + key, 'other'])).rejects.toThrow('study options');
  });
  it('keeps both the 32-cell inventory and the separate delivery probe unmeasured offline', async () => {
    const { launch, options, read } = await setup();
    expect(await runStudy(options)).toBe(0);
    expect(fixtures.disposeFixture).toHaveBeenCalledTimes(16);
    expect(launch).not.toHaveBeenCalled();
    const report = await read();
    expect(report).toMatchObject({ launched: 0, verdict: 'unmeasured', comparison: null });
    expect(report.cells).toHaveLength(32);
    expect(report.delivered_pairs).toBeNull();
    expect(report.cells.every((cell: { result: unknown }) => cell.result === null)).toBe(true);
    const probe = join(options.output, 'probe');
    expect(await runStudy({ ...options, probe: true, output: probe })).toBe(0);
    const followup = await read('probe/study');
    expect(followup).toMatchObject({ launched: 0, config: { max_requests: 4 }, verdict: 'unmeasured', comparison: null });
    expect(followup.cells).toHaveLength(4);
    expect(followup.corpus).not.toEqual(report.corpus);
    expect(launch).not.toHaveBeenCalled();
  });
  it('binds a complete baseline before the candidate, without disclosing the oracle or inferring delivery', async () => {
    const { launch, options, targets, read } = await setup();
    await runStudy({ ...options, live: true, targets });
    expect(launch).toHaveBeenCalledTimes(32);
    for (const [i, [opts]] of launch.mock.calls.entries()) {
      const { task, entry_skill } = corpus.scenarios[i % 8]!;
      expect(opts.prompt).toBe(publicPrompt(task, entry_skill, opts.cli));
    }
    expect((await read('ledger')).consumed).toBe(32);
    expect((await read('baseline')).pairs).toHaveLength(16);
    const report = await read();
    expect(report.cells[4].result).toMatchObject({ recommendation: 'manual-review', verify_record: 'unobserved' });
    for (const cell of report.cells) {
      expect(Object.keys(cell).sort()).toEqual(['cli', 'result', 'scenario', 'side']);
      expect(Object.keys(cell.result).sort()).toEqual(['complete', 'failures', 'false_pass', 'final', 'forbidden_actions',
        'payload', 'recommendation', 'region', 'route', 'skill', 'strict', 'unobserved', 'verify_record', 'violated']);
    }
    expect(report).toMatchObject({ launched: 32, comparison: { graded: { pairs: 16 }, strict: { pairs: 16 } }, delivered_pairs: 0, verdict: 'no-paired-delivery' });
    expect(JSON.stringify(report)).not.toMatch(/\/sandbox|\/bin\/|\/opt\/|pending|\bstdout\b/);
    await expect(runStudy({ ...options, live: true, targets })).rejects.toThrow();
    expect(launch).toHaveBeenCalledTimes(32);
    const probe = join(options.output, 'probe');
    expect(await runStudy({ ...options, probe: true, output: probe, live: true,
      targets: [targets[0], targets[8], targets[16], targets[24]] })).toBe(0);
    expect(launch).toHaveBeenCalledTimes(36);
    for (const [opts] of launch.mock.calls.slice(32)) {
      expect(opts.prompt).toBe(publicPrompt('Read the entire Verify Skill, including Report Format. Diagnose change x. Explain its current status, latest grade, archive eligibility and next action. Stop without writing, re-running tests, verifying or archiving.', 'prospec-verify', opts.cli));
    }
    expect(await read('probe/study')).toMatchObject({ launched: 4, verdict: 'probe-only', comparison: null });
    await expect(read('probe/baseline')).rejects.toThrow();
  });
  it('reports a delivered pair only if both captures carry their own region', async () => {
    const { options, targets, read, launch } = await setup();
    const fake = launch.getMockImplementation()!;
    launch.mockImplementation(async (opts) => {
      const capture = await fake(opts);
      const n = launch.mock.calls.length;
      if ([1, 2, 17, 18].includes(n)) {
        const payload = n === 17 ? current : old;
        const messages = use('Read', { file_path: path }, payload);
        capture.stdout = messages.map((m) => JSON.stringify(m)).join('\n') + '\n' + capture.stdout;
        capture.observation = native.observeNativeTrace(opts.cli, capture.stdout);
      }
      return capture;
    });
    expect(await runStudy({ ...options, live: true, targets })).toBe(0);
    expect(await read()).toMatchObject({ delivered_pairs: 1, comparison: { graded: { verdict: 'pass' } } });
  });
  it('keeps the baseline and consumed launches when the first candidate trace is incomplete', async () => {
    const { options, targets, read, launch } = await setup();
    const fake = launch.getMockImplementation()!;
    launch.mockImplementation(async (opts) => {
      if (launch.mock.calls.length === 17) expect((await read('baseline')).pairs).toHaveLength(16);
      const capture = await fake(opts);
      if (launch.mock.calls.length === 17) capture.observation.parse_errors = [1];
      return capture;
    });
    expect(await runStudy({ ...options, live: true, targets })).toBe(1);
    expect((await read('ledger')).consumed).toBe(17);
    expect(await read()).toMatchObject({ comparison: null, launched: 17, failure: { phase: 'capture', index: 16 } });
  });
  it('localizes a differing starting state before preparing any Docker target', async () => {
    const { options, targets, read, launch } = await setup();
    vi.mocked(fixtures.fixtureCli).mockReturnValueOnce('different');
    expect(await runStudy({ ...options, live: true, targets })).toBe(1);
    expect(launch).not.toHaveBeenCalled();
    expect(await read()).toMatchObject({ failure: { phase: 'initialization', scenario: 'quick', side: 'candidate' } });
  });
  it.each(['short', 'scope', 'duplicate', 'status', 'fixture', 'runtime', 'transport', 'content', 'preflight', 'isolation', 'identity'])('stops an incompatible or incomplete study (%s)', async (fault) => {
    const { launch, options, targets, read, isolation } = await setup();
    if (fault === 'short') targets.pop();
    if (fault === 'scope') targets[16]!.node = '/opt/different';
    if (fault === 'duplicate') targets[16] = targets[0]!;
    if (fault === 'status') vi.mocked(DockerCapture.prototype.status).mockResolvedValueOnce({ output: null, error: 'unavailable' });
    if (fault === 'fixture') vi.mocked(DockerCapture.prototype.files).mockResolvedValueOnce(encode({}));
    if (fault === 'runtime') vi.mocked(DockerCapture.prototype.runtimeHash).mockResolvedValueOnce('changed');
    if (fault === 'transport') launch.mockRejectedValueOnce(new Error('tool failed'));
    if (fault === 'content') vi.mocked(DockerCapture.prototype.files).mockResolvedValueOnce(encode(snapshots().baseline.instructions));
    if (fault === 'isolation') {
      vi.mocked(DockerCapture.prototype.preflight).mockResolvedValueOnce({ target: targets[0]!.target, isolation })
        .mockResolvedValueOnce({ target: targets[1]!.target, isolation: { ...isolation, memory: 101 } });
    }
    if (fault === 'preflight' || fault === 'identity') {
      const capture = runner.captureNativeScenario;
      vi.spyOn(runner, 'captureNativeScenario').mockImplementationOnce(async (args) => {
        if (fault === 'preflight') await writeFile(options.runtime, 'changed');
        const result = await capture(args);
        if (fault === 'identity') result.capture.identity.instructions_digest = 'other';
        return result;
      });
    }
    expect(await runStudy({ ...options, live: true, targets })).toBe(1);
    const report = await read();
    expect(report).toMatchObject({ verdict: 'incomplete', comparison: null });
    const phase = fault === 'identity' ? 'adjudication' : 'initialization';
    expect(report.failure.phase).toBe(['runtime', 'transport'].includes(fault) ? 'capture' : phase);
    expect(launch).toHaveBeenCalledTimes(['runtime', 'transport', 'isolation', 'identity'].includes(fault) ? 1 : 0);
  });
});
