import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { execFileSync } from 'node:child_process';
import { runCliInProcess } from './helpers/run-cli.js';
import { mergeCliReview } from './helpers/evidence.js';
import { gitIn } from '../helpers/git-fixture.js';

// In-process runs still shell out to git via the drift/status/check services;
// keep the generous file-level timeout the git-bound e2e files use (PB-010).
vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

let tmpDir: string;
const runCli = (args: string[], options: { cwd?: string } = {}) =>
  runCliInProcess(args, { cwd: options.cwd ?? tmpDir });

beforeEach(async () => {
  tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'prospec-e2e-'));
  gitIn(tmpDir, 'init', '-q');
});

afterEach(async () => {
  await fs.promises.rm(tmpDir, { recursive: true, force: true });
});

describe('prospec check E2E', () => {
  function writeFixture(rel: string, content: string): void {
    const abs = path.join(tmpDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }

  function scaffoldProject(): void {
    writeFixture(
      '.prospec.yaml',
      [
        'version: "1.0"',
        'project:',
        '  name: e2e',
        'paths:',
        '  base_dir: prospec',
        'knowledge:',
        '  base_path: prospec/ai-knowledge',
      ].join('\n'),
    );
    writeFixture('prospec/specs/features/demo.md', '#### REQ-DEMO-001: Demo\nsee REQ-DEMO-001\n');
    writeFixture('.prospec/changes/done/tasks.md', '- [x] T1 implemented ~5 lines\n- [ ] T2 [M] manual step ~5 lines\n');
  }

  /** The no-test-command skip reason is only reachable once the git / changes-dir /
   *  digest guards pass — without a repo the truthful reason is "not a git
   *  repository" (the #103 guard reorder made that ordering observable). */
  function gitInitFixture(): void {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: tmpDir, stdio: 'pipe' });
    git('init', '-q');
    git('config', 'user.email', 'e2e@test.dev');
    git('config', 'user.name', 'e2e');
    git('add', '.');
    git('commit', '-q', '-m', 'fixture');
  }

  it('exits 0 on a consistent project and reports skipped checks honestly', async () => {
    scaffoldProject();
    const { stdout, exitCode } = await runCli(['check', '--strict']);
    expect(exitCode).toBe(0);
    expect(stdout).toContain('PASS  req-references');
    expect(stdout).toContain('PASS  task-completion');
    // fixture has no module-map — knowledge-health must degrade to an explicit skip
    expect(stdout).toContain('SKIP  knowledge-health');
    expect(stdout).toContain('module boundaries unknown');
    expect(stdout).toContain('not-checked');
  });

  it('check --record-review --graded-by records the grading context inside review_provenance', async () => {
    scaffoldProject();
    writeFixture(
      '.prospec/changes/done/metadata.yaml',
      ['name: done', 'created_at: 2026-08-01T00:00:00.000Z', 'status: implemented'].join('\n') + '\n',
    );
    gitInitFixture();
    await mergeCliReview(tmpDir, 'done');
    const recorded = await runCli([
      'check', '--record-review', '--graded-by', 'in-session', '--change', 'done',
    ]);
    expect(recorded.exitCode).toBe(0);
    const metadata = fs.readFileSync(
      path.join(tmpDir, '.prospec', 'changes', 'done', 'metadata.yaml'),
      'utf-8',
    );
    // nested under review_provenance, not a stray top-level key (review TQ-2/TQ-4)
    expect(metadata).toMatch(/review_provenance:\n(?:[ \t]+\S[^\n]*\n)*?[ \t]+graded_by: in-session/);
    // the flag is enum-validated at the parser layer (REQ-CLI-012)
    const refused = await runCli(['check', '--record-review', '--graded-by', 'myself']);
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain('graded-by');
  });

  it('refuses --scoped without --record-tests and records a scoped run only with the key configured (REQ-CLI-067)', async () => {
    scaffoldProject();
    writeFixture(
      '.prospec/changes/done/metadata.yaml',
      ['name: done', 'created_at: 2026-08-01T00:00:00.000Z', 'status: implemented'].join('\n') + '\n',
    );
    gitInitFixture();
    const metadataPath = path.join(tmpDir, '.prospec', 'changes', 'done', 'metadata.yaml');
    const lone = await runCli(['check', '--scoped']);
    expect(lone.exitCode).not.toBe(0);
    expect(lone.stderr + lone.stdout).toContain('--record-tests');

    const before = fs.readFileSync(metadataPath, 'utf-8');
    const unset = await runCli(['check', '--record-tests', '--scoped', '--change', 'done']);
    expect(unset.stdout).toContain('test_evidence.scoped_command');
    expect(fs.readFileSync(metadataPath, 'utf-8')).toBe(before);

    fs.appendFileSync(path.join(tmpDir, '.prospec.yaml'),
      `\ntech_stack:\n  test_command: ${JSON.stringify(`${process.execPath} -e 0`)}\ntest_evidence:\n  scoped_command: ${JSON.stringify(`${process.execPath} -e 0`)}\n`);
    const scoped = await runCli(['check', '--record-tests', '--scoped', '--change', 'done']);
    expect(scoped.exitCode).toBe(0);
    expect(scoped.stdout).toContain('[scoped]');
    expect(fs.readFileSync(metadataPath, 'utf-8')).toMatch(/test_attempt:\n(?:[ \t]+\S[^\n]*\n)*?[ \t]+tier: scoped/);
  });

  it.each([
    ['unset', '', { version: 1, excluded_path: 'prospec/ai-knowledge' }],
    ['false', '  exclude_knowledge: false\n', { version: 1, reuse: 'full-run' }],
  ] as const)('with exclude_knowledge %s, every gate cites the recorded full run and never a scoped one (REQ-TESTS-171, REQ-TESTS-179)', async (state, key, policy) => {
    scaffoldProject();
    const counter = path.join(path.dirname(tmpDir), `${path.basename(tmpDir)}-invocations.log`);
    writeFixture('count.cjs', `require('node:fs').appendFileSync(${JSON.stringify(counter)}, 'x');\n`);
    const node = JSON.stringify(`${process.execPath} count.cjs`);
    fs.appendFileSync(path.join(tmpDir, '.prospec.yaml'),
      `\ntech_stack:\n  test_command: ${node}\ntest_evidence:\n  scoped_command: ${node}\n${key}`);
    writeFixture('prospec/CONSTITUTION.md', '# Constitution\n\n## Principles\n\n### [MUST] Tests\n\n**Description**: Test behavior.\n\n**Verify**: Tests pass.\n');
    writeFixture('prospec/ai-knowledge/notes.md', '# Notes\n');
    writeFixture(
      '.prospec/changes/done/metadata.yaml',
      ['name: done', 'created_at: 2026-08-01T00:00:00.000Z', 'status: implemented', 'scale: quick'].join('\n') + '\n',
    );
    gitInitFixture();
    const invocations = () => (fs.existsSync(counter) ? fs.readFileSync(counter, 'utf-8').length : 0);
    const reuse = async () => {
      await runCli(['check', '--json']);
      const report = JSON.parse(fs.readFileSync(path.join(tmpDir, 'prospec-report.json'), 'utf-8'));
      return report.test_evidence?.done;
    };
    const certified = { exit_code: 0, command: expect.stringContaining('count.cjs'), test_policy: policy };
    try {
      expect((await runCli(['check', '--record-tests', '--change', 'done'])).exitCode).toBe(0);
      expect(invocations()).toBe(1);
      // First round clean, inputs unchanged: the report certifies reuse and verify adds 0 runs.
      expect(await reuse()).toMatchObject(certified);
      // A Knowledge-only edit keeps the record only while Knowledge stays out of the test inputs.
      writeFixture('prospec/ai-knowledge/notes.md', '# Notes\n\nEdited.\n');
      if (state === 'unset') expect(await reuse()).toMatchObject(certified);
      else {
        expect(await reuse()).toBeUndefined();
        expect((await runCli(['check', '--record-tests', '--change', 'done'])).exitCode).toBe(0);
      }
      const recorded = invocations();
      expect(recorded).toBe(state === 'unset' ? 1 : 2);
      // Review merge and verify record adjudicate from the same record without another run.
      await mergeCliReview(tmpDir, 'done');
      for (const args of [
        ['change', 'log', '--change', 'done', '--skill', 'prospec-review', '--result', 'PASS'],
        ['check', '--record-review', '--graded-by', 'fresh-subagent', '--change', 'done'],
        ['verify', 'record', '--change', 'done', '--dimension', 'delta-spec-compliance=PASS', '--dimension', 'constitution=PASS',
          '--dimension', 'design=not-applicable', '--graded-by', 'fresh-subagent'],
      ]) {
        const result = await runCli(args);
        expect(result.exitCode, `${args.join(' ')}: ${result.stderr}`).toBe(0);
      }
      expect(invocations()).toBe(recorded);
      // An explicit record still runs the suite.
      expect((await runCli(['check', '--record-tests', '--change', 'done'])).exitCode).toBe(0);
      expect(invocations()).toBe(recorded + 1);
      // Only a scoped run since: no reuse, so verify needs one more full run.
      expect((await runCli(['check', '--record-tests', '--scoped', '--change', 'done'])).exitCode).toBe(0);
      expect(invocations()).toBe(recorded + 2);
      expect(await reuse()).toBeUndefined();
      expect(invocations()).toBe(recorded + 2);
    } finally {
      fs.rmSync(counter, { force: true });
    }
  });

  it.skipIf(process.platform === 'win32').each([
    ['a record written under the repository-input policy', true],
    ['no record', false],
  ])('names exclude_knowledge: false when the default exclusion cannot be proven, starting from %s (REQ-TYPES-115)', async (_start, recordedFirst) => {
    scaffoldProject();
    const key = 'test_evidence:\n  exclude_knowledge: false\n';
    const configPath = path.join(tmpDir, '.prospec.yaml');
    fs.appendFileSync(configPath, `\ntech_stack:\n  test_command: ${JSON.stringify(`${process.execPath} -e 0`)}\n${recordedFirst ? key : ''}`);
    writeFixture('prospec/ai-knowledge/notes.md', '# Notes\n');
    fs.symlinkSync('prospec/ai-knowledge/notes.md', path.join(tmpDir, 'alias'));
    const metadataPath = path.join(tmpDir, '.prospec', 'changes', 'done', 'metadata.yaml');
    writeFixture('.prospec/changes/done/metadata.yaml',
      ['name: done', 'created_at: 2026-08-01T00:00:00.000Z', 'status: implemented'].join('\n') + '\n');
    gitInitFixture();
    const record = () => runCli(['check', '--record-tests', '--change', 'done']);
    if (recordedFirst) {
      const kept = await record();
      expect(kept.exitCode).toBe(0);
      expect(kept.stdout).not.toContain('exclude_knowledge');
      expect(fs.readFileSync(metadataPath, 'utf-8')).toContain('scope: repository-inputs-v2');
      fs.writeFileSync(configPath, fs.readFileSync(configPath, 'utf-8').replace(key, ''));
    }
    const refused = await record();
    const wayOut = 'set test_evidence.exclude_knowledge: false in .prospec.yaml';
    expect(refused.stdout).toMatch(/not recorded[^\n]*Symlink crosses Knowledge exclusion: alias/);
    expect(refused.stdout).toContain(wayOut);
    const attempt = /^test_attempt:\n(?:[ \t].*\n)*/m.exec(fs.readFileSync(metadataPath, 'utf-8'))?.[0] ?? '';
    expect(attempt).toContain('outcome: unprovable');
    expect(attempt.replace(/\s+/g, ' ')).toContain(wayOut);
    // Following the hint makes the same inputs provable again.
    fs.appendFileSync(configPath, key);
    expect((await record()).exitCode).toBe(0);
    expect(fs.readFileSync(metadataPath, 'utf-8')).toContain('outcome: passed');
  });

  it('lists the two adjudication checks and the parsed Constitution inventory', async () => {
    scaffoldProject();
    writeFixture(
      'prospec/CONSTITUTION.md',
      '# C\n\n## Principles\n\n### [MUST] Tagged rule\n\n**Verify**: x.\n\n### Untagged rule\n\nprose\n',
    );
    gitInitFixture();
    const { stdout, exitCode } = await runCli(['check']);
    expect(exitCode).toBe(0);
    // both new checks appear with their own status line, with the state PINNED —
    // an alternation over every status would pass whatever the engine reported.
    // This fixture declares no test command, so the honest state is SKIP + reason.
    expect(stdout).toContain('SKIP  test-provenance');
    expect(stdout).toMatch(/SKIP\s+test-provenance[^\n]*no test command configured/);
    expect(stdout).toContain('WARN  constitution-severity');
    expect(stdout).toContain('Constitution rules: 2 parsed');
    expect(stdout).toContain('1 untagged');
  });

  it('refuses --escaped-defects as an unknown option and writes no report (REQ-CLI-022)', async () => {
    scaffoldProject();
    const { stderr, exitCode } = await runCli(['check', '--escaped-defects', '--json']);
    expect(exitCode).not.toBe(0);
    expect(stderr).toContain("unknown option '--escaped-defects'");
    expect(fs.existsSync(path.join(tmpDir, 'escaped-defect-report.json'))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, 'prospec-report.json'))).toBe(false);
  });

  it('exits 1 with --strict on injected drift, 0 without --strict', async () => {
    scaffoldProject();
    writeFixture('prospec/specs/features/demo.md', '#### REQ-DEMO-001: Demo\nsee REQ-DANGLING-999\n');
    const strict = await runCli(['check', '--strict']);
    expect(strict.exitCode).toBe(1);
    expect(strict.stdout).toContain('REQ-DANGLING-999');
    const loose = await runCli(['check']);
    expect(loose.exitCode).toBe(0);
    expect(loose.stdout).toContain('FAIL  req-references');
  });

  it('writes a byte-identical report across two runs apart from generated_at (SC-003)', async () => {
    scaffoldProject();
    await runCli(['check', '--json']);
    const first = fs.readFileSync(path.join(tmpDir, 'prospec-report.json'), 'utf-8');
    await runCli(['check', '--json']);
    const second = fs.readFileSync(path.join(tmpDir, 'prospec-report.json'), 'utf-8');
    const strip = (s: string) => s.replace(/"generated_at": "[^"]+"/, '"generated_at": "X"');
    expect(strip(first)).toBe(strip(second));
  });

  it('--init-ci scaffolds both workflows once and is rerun-safe', async () => {
    scaffoldProject();
    const first = await runCli(['check', '--init-ci']);
    expect(first.exitCode).toBe(0);
    for (const file of ['prospec-check.yml', 'prospec-check-comment.yml']) {
      expect(first.stdout).toContain(`Created .github/workflows/${file}`);
      expect(fs.readFileSync(path.join(tmpDir, '.github/workflows', file), 'utf-8')).toContain('permissions:');
    }
    const second = await runCli(['check', '--init-ci']);
    expect(second.exitCode).toBe(0);
    expect(second.stdout).not.toContain('Created');
    expect(second.stdout.match(/already exists/g)).toHaveLength(2);
  });
});

describe('prospec mcp E2E', () => {
  // The serve daemon itself is covered by the in-memory contract suite
  // (tests/contract/mcp-server.test.ts) — e2e only freezes the CLI registration.
  it('registers the mcp command with a serve subcommand', async () => {
    const help = await runCli(['mcp', '--help']);
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain('serve');
    expect(help.stdout).toContain('read-only');
  });

  it('mcp serve without .prospec.yaml fails on stderr, never stdout', async () => {
    const result = await runCli(['mcp', 'serve']);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('.prospec.yaml');
    expect(result.stdout).toBe('');
  });

  it('mcp serve --help documents --cwd', async () => {
    const help = await runCli(['mcp', 'serve', '--help']);
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain('--cwd');
  });

  it('mcp serve --cwd resolves .prospec.yaml against the given dir, not the launch dir', async () => {
    // Launch dir (tmpDir) has no config; --cwd points at another config-less dir.
    // The guard must report the --cwd path — proving it honors --cwd rather than
    // falling back to process.cwd() (which would yield the generic message).
    const targetDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'prospec-mcp-cwd-'));
    try {
      const result = await runCli(['mcp', 'serve', '--cwd', targetDir]);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(targetDir);
      expect(result.stderr).toContain('.prospec.yaml');
      expect(result.stdout).toBe('');
    } finally {
      await fs.promises.rm(targetDir, { recursive: true, force: true });
    }
  });

  describe('prospec quickstart', () => {
    it('scaffolds in one command, deploys the onboarding skill off the entry config, and names the next step', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'e2e-quickstart' }),
      );

      const { stdout, exitCode } = await runCli([
        'quickstart',
        '--name',
        'e2e-quickstart',
        '--agents',
        'claude',
        '--language',
        'English',
      ]);

      expect(exitCode).toBe(0);

      // init + agent sync ran
      expect(fs.existsSync(path.join(tmpDir, '.prospec.yaml'))).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, 'CLAUDE.md'))).toBe(true);
      expect(
        fs.existsSync(path.join(tmpDir, '.claude/skills/prospec-explore/SKILL.md')),
      ).toBe(true);

      // the excludeFromEntryConfig skill IS deployed on disk (invocable)...
      expect(
        fs.existsSync(
          path.join(tmpDir, '.claude/skills/prospec-quickstart/SKILL.md'),
        ),
      ).toBe(true);

      // ...and CLAUDE.md's registry is slim (claude surfaces SKILL.md frontmatter):
      // no per-skill table at all, so nothing — including the excluded quickstart —
      // is enumerated. Full-table exclusion is covered by the agent-sync unit test
      // (skills array) and the integration contract (AGENTS.md).
      const claudeMd = await fs.promises.readFile(
        path.join(tmpDir, 'CLAUDE.md'),
        'utf-8',
      );
      expect(claudeMd).not.toContain('### /prospec-'); // slim: no per-skill entries
      expect(claudeMd).toContain('/prospec-'); // slim pointer names the command family

      // the hand-off line names the exact next slash command
      expect(stdout).toContain('prospec-quickstart');
    });

    it('is re-runnable: a second run skips init', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'e2e-quickstart-rerun' }),
      );
      const first = await runCli([
        'quickstart',
        '--agents',
        'claude',
        '--language',
        'English',
      ]);
      expect(first.exitCode).toBe(0);

      const { stdout, exitCode } = await runCli([
        'quickstart',
        '--agents',
        'claude',
        '--language',
        'English',
      ]);
      expect(exitCode).toBe(0);
      expect(stdout).toContain('skipped');
    });
  });
});
