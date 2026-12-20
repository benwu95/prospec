import { withVerifiedPremise } from '../helpers/premise.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { parse as parseYamlRaw } from 'yaml';
import { enterQuickTasks, passVerifier } from './helpers/planning.js';
import { mergeCliReview, recordCliEvidence } from './helpers/evidence.js';
import { runCliInProcess } from './helpers/run-cli.js';
import { gitIn } from '../helpers/git-fixture.js';

// In-process runs still shell out to git via the drift/status/check services;
// keep the generous file-level timeout the git-bound e2e files use (PB-010).
vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

let tmpDir: string;
const runCli = (args: string[], options: { cwd?: string } = {}) =>
  runCliInProcess(args, { cwd: options.cwd ?? tmpDir });

async function authorPremise(name: string): Promise<void> {
  const file = path.join(tmpDir, '.prospec/changes', name, 'proposal.md');
  await fs.promises.writeFile(file, withVerifiedPremise(await fs.promises.readFile(file, 'utf8')));
}

beforeEach(async () => {
  tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'prospec-e2e-'));
  gitIn(tmpDir, 'init', '-q');
});

afterEach(async () => {
  await fs.promises.rm(tmpDir, { recursive: true, force: true });
});

describe('CLI E2E — change & spec', () => {
  describe('prospec change story', () => {
    it('requires a declared scope and preserves explicit list and empty inputs', async () => {
      await fs.promises.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'scope-test' }));
      await runCli(['init', '--name', 'scope-test', '--agents', 'claude']);
      const omitted = await runCli(['change', 'story', 'unknown-scope']);
      expect(omitted.exitCode).not.toBe(0);
      expect(omitted.stderr).toContain('--no-related-modules');
      expect(fs.existsSync(path.join(tmpDir, '.prospec/changes/unknown-scope'))).toBe(false);
      for (const [name, flags, modules] of [
        ['declared', ['--related-module', 'new-module'], ['new-module']],
        ['empty', ['--no-related-modules'], []],
      ] as const) {
        expect((await runCli(['change', 'story', name, ...flags])).exitCode).toBe(0);
        const raw = await fs.promises.readFile(path.join(tmpDir, '.prospec/changes', name, 'metadata.yaml'), 'utf8');
        expect(parseYamlRaw(raw)).toMatchObject({ related_modules: modules });
      }
      const beforeMutation = await fs.promises.readFile(path.join(tmpDir, '.prospec/changes/empty/metadata.yaml'), 'utf8');
      const mutation = await runCli(['change', 'story', 'empty', '--freeze-scenarios', '--no-related-modules']);
      expect(mutation.exitCode).not.toBe(0);
      expect(mutation.stderr).toContain('cannot be combined with create options');
      expect(await fs.promises.readFile(path.join(tmpDir, '.prospec/changes/empty/metadata.yaml'), 'utf8')).toBe(beforeMutation);
    });

    it('should create a change with proposal and metadata', async () => {
      // Setup: init first
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'change-test' }),
      );
      await runCli(['init', '--name', 'change-test', '--agents', 'claude']);

      const { exitCode } = await runCli([
        'change',
        'story',
        'add-feature', '--no-related-modules',
        '--description',
        'A new feature for testing',
      ]);
      expect(exitCode).toBe(0);

      // Verify change directory structure
      const changePath = path.join(tmpDir, '.prospec', 'changes', 'add-feature');
      expect(fs.existsSync(path.join(changePath, 'proposal.md'))).toBe(true);
      expect(fs.existsSync(path.join(changePath, 'metadata.yaml'))).toBe(true);
    });

    it('produces parseable metadata.yaml when --description contains quotes', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'quoted-test' }),
      );
      await runCli(['init', '--name', 'quoted-test', '--agents', 'claude']);

      const { exitCode } = await runCli([
        'change',
        'story',
        'quoted-story', '--no-related-modules',
        '--description',
        'say "review" now',
      ]);
      expect(exitCode).toBe(0);

      const metadataRaw = await fs.promises.readFile(
        path.join(tmpDir, '.prospec', 'changes', 'quoted-story', 'metadata.yaml'),
        'utf-8',
      );
      const metadata = parseYamlRaw(metadataRaw) as { description: string; status: string };
      expect(metadata.status).toBe('story');
      expect(metadata.description).toBe('say "review" now');
    });

    // issue #131 — the registration must survive the real serializer: `#131`
    // unquoted opens a YAML comment and the value disappears on read-back.
    it('records --issue and round-trips a reference that would read as a comment', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'issue-test' }),
      );
      await runCli(['init', '--name', 'issue-test', '--agents', 'claude']);

      const { exitCode } = await runCli([
        'change',
        'story',
        'linked-story', '--no-related-modules',
        '--description',
        'Linked to a tracker item',
        '--issue',
        '#131',
      ]);
      expect(exitCode).toBe(0);

      const metadataRaw = await fs.promises.readFile(
        path.join(tmpDir, '.prospec', 'changes', 'linked-story', 'metadata.yaml'),
        'utf-8',
      );
      expect(parseYamlRaw(metadataRaw)).toMatchObject({ issue: '#131' });

      const { stdout } = await runCli(['status']);
      expect(stdout).toContain('#131');
    });

    it('leaves no issue key in metadata.yaml when --issue is omitted', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'issue-test' }),
      );
      await runCli(['init', '--name', 'issue-test', '--agents', 'claude']);
      await runCli(['change', 'story', 'unlinked-story', '--no-related-modules', '--description', 'No tracker item']);
      await authorPremise('unlinked-story');

      const metadataRaw = await fs.promises.readFile(
        path.join(tmpDir, '.prospec', 'changes', 'unlinked-story', 'metadata.yaml'),
        'utf-8',
      );
      // absent, not `issue: ""` / `issue: null` — the two must stay distinguishable
      expect(metadataRaw).not.toContain('issue');
      expect(parseYamlRaw(metadataRaw)).not.toHaveProperty('issue');

      const { stdout } = await runCli(['status']);
      expect(stdout).not.toContain('issue:');
    });

    // The value lands in `prospec status`'s per-change block and in the archive
    // summary that is copied verbatim into the committed audit trail, so a
    // multi-line value is collapsed to one line at the sinks (the same defence
    // `escapeTableCell` / `toInlineCodeSpan` apply) rather than being validated.
    it('collapses a multi-line --issue so it cannot forge structure', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'issue-test' }),
      );
      await runCli(['init', '--name', 'issue-test', '--agents', 'claude']);

      const { exitCode } = await runCli([
        'change',
        'story',
        'forged-story', '--no-related-modules',
        '--issue',
        '#131\n\n## Forged Heading\n\n- **Quality Grade**: S',
      ]);
      expect(exitCode).toBe(0);

      const metadataRaw = await fs.promises.readFile(
        path.join(tmpDir, '.prospec', 'changes', 'forged-story', 'metadata.yaml'),
        'utf-8',
      );
      expect(parseYamlRaw(metadataRaw)).toMatchObject({
        issue: '#131 ## Forged Heading - **Quality Grade**: S',
      });
      // structure-scoped: no metadata LINE may begin with the forged heading
      expect(metadataRaw.split('\n').some((l) => l.startsWith('## Forged'))).toBe(false);

      // and the status block stays one change, not four stray lines
      const { stdout } = await runCli(['status']);
      const issueLines = stdout.split('\n').filter((l) => l.includes('issue:'));
      expect(issueLines).toHaveLength(1);
      expect(stdout.split('\n').some((l) => l.startsWith('## Forged'))).toBe(false);
    });
  });

  describe('prospec change plan', () => {
    it('should fail without a prior story', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'plan-test' }),
      );
      await runCli(['init', '--name', 'plan-test', '--agents', 'claude']);

      const { exitCode } = await runCli(['change', 'plan', '--change', 'nonexistent']);
      expect(exitCode).not.toBe(0);
    });
  });

  describe('prospec status', () => {
    it('should report the clean state when nothing is in flight', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'status-test' }),
      );
      await runCli(['init', '--name', 'status-test', '--agents', 'claude']);

      const { stdout, exitCode } = await runCli(['status']);
      expect(exitCode).toBe(0);
      expect(stdout).toContain('No in-progress changes');
    });

    it('should route an in-flight change to its next station', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'status-test' }),
      );
      await runCli(['init', '--name', 'status-test', '--agents', 'claude']);
      await runCli(['change', 'story', 'add-feature', '--no-related-modules', '--description', 'Routing e2e']);
      await authorPremise('add-feature');

      const { stdout, exitCode } = await runCli(['status']);
      expect(exitCode).toBe(0);
      expect(stdout).toContain('add-feature');
      expect(stdout).toMatch(/next:\s+prospec-plan/);
      expect(stdout).not.toMatch(/next:\s+\/prospec-plan/);
      // REQ-CLI-039: the next station is surfaced as an actionable target — the
      // canonical skill identity as the action, and the path resolved from the
      // configured `claude` agent as a separate fallback, never a hardcoded dir.
      expect(stdout).toMatch(/action:\s+invoke skill prospec-plan/);
      expect(stdout).toMatch(/fallback:\s+read \.claude\/skills\/prospec-plan\/SKILL\.md/);
      expect(stdout).toContain('before executing station checks');
      // The reference map still resolves against the SAME agent deployment.
      expect(stdout).toMatch(/read:\s+.*\.claude\/skills\/prospec-plan\/references\//);
    });

    it('keeps the skill action when the project configures no agent, without inventing a path', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'status-test' }),
      );
      await runCli(['init', '--name', 'status-test', '--agents', 'claude']);
      await runCli(['change', 'story', 'add-feature', '--no-related-modules', '--description', 'Routing e2e']);
      await authorPremise('add-feature');
      // Drop the agents list: the deployment root is gone, the station is not.
      const configPath = path.join(tmpDir, '.prospec.yaml');
      const config = await fs.promises.readFile(configPath, 'utf-8');
      await fs.promises.writeFile(
        configPath,
        config.split('\n').filter((line) => !/^\s*(agents:|\s*- claude)/.test(line)).join('\n'),
      );

      const { stdout, exitCode } = await runCli(['status']);
      expect(exitCode).toBe(0);
      expect(stdout).toMatch(/action:\s+invoke skill prospec-plan/);
      expect(stdout).not.toContain('fallback:');
      expect(stdout).not.toContain('.claude/skills');
    });

    it('carries the identity additively in --json, beside the existing route fields', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'status-test' }),
      );
      await runCli(['init', '--name', 'status-test', '--agents', 'claude']);
      await runCli(['change', 'story', 'add-feature', '--no-related-modules', '--description', 'Routing e2e']);
      await authorPremise('add-feature');

      const { stdout, exitCode } = await runCli(['status', '--json']);
      expect(exitCode).toBe(0);
      const report = JSON.parse(stdout) as {
        changes: {
          next: string;
          nextSkill?: string;
          nextSkillPath?: string;
          nextReferenceMap?: unknown[];
          code: string;
        }[];
      };
      const route = report.changes[0]!;
      expect(route.next).toBe('plan');
      expect(route.nextSkill).toBe('prospec-plan');
      expect(route.nextSkillPath).toBe('.claude/skills/prospec-plan/SKILL.md');
      expect(route.code).toBe('LIFECYCLE_NEXT');
      expect(Array.isArray(route.nextReferenceMap)).toBe(true);
    });

    it('should fail without .prospec.yaml', async () => {
      const { exitCode } = await runCli(['status']);
      expect(exitCode).not.toBe(0);
    });

    // End to end over the real artifacts a Windows checkout produces
    // (the Git for Windows installer sets `core.autocrlf=true` and this repo ships
    // no `.gitattributes`): both the router and the drift engine read tasks.md, and
    // both used to see an empty task list under CRLF.
    it('routes and checks a CRLF task list exactly like its LF form', async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'crlf-test' }),
      );
      await runCli(['init', '--name', 'crlf-test', '--agents', 'claude']);
      await runCli(['change', 'story', 'add-feature', '--no-related-modules', '--description', 'CRLF routing e2e']);
      await authorPremise('add-feature');
      await runCli(['change', 'scale', 'quick']);
      const proposalPath = path.join(tmpDir, '.prospec', 'changes', 'add-feature', 'proposal.md');
      await fs.promises.writeFile(
        proposalPath,
        '# Proposal: add-feature\n\n## User Story\n\n### US-1: Title [P1]\n\n**Acceptance Scenarios:**\n- WHEN trigger THEN result\n',
      );
      await runCli(['change', 'story', 'add-feature', '--freeze-scenarios']);
      await runCli(['change', 'tasks']);

      await passVerifier(tmpDir, 'tasks');
      const tasksPath = path.join(tmpDir, '.prospec', 'changes', 'add-feature', 'tasks.md');
      const TASKS = ['- [x] T1 done', '- [ ] T2 pending', '- [ ] T3 [M] manual', ''].join('\n');
      const taskCompletion = async (): Promise<unknown> => {
        await runCli(['check', '--json']);
        const report = JSON.parse(
          await fs.promises.readFile(path.join(tmpDir, 'prospec-report.json'), 'utf-8'),
        ) as { structural: { checks: { id: string; status: string }[] } };
        return report.structural.checks.find((c) => c.id === 'task-completion');
      };

      await fs.promises.writeFile(tasksPath, TASKS);
      const lfStatus = await runCli(['status']);
      const lfCheck = await taskCompletion();

      await fs.promises.writeFile(tasksPath, TASKS.replace(/\n/g, '\r\n'));
      const crlfStatus = await runCli(['status']);
      const crlfCheck = await taskCompletion();

      expect(crlfStatus.stdout).toBe(lfStatus.stdout);
      expect(crlfCheck).toEqual(lfCheck);
      // Anti-vacuity: both sides would also agree on "no tasks parsed at all".
      expect(lfStatus.stdout).toContain('1/2');
      expect(lfCheck).toBeDefined();
    });
  });

  describe('prospec spec show', () => {
    const SPEC = [
      '---',
      'feature: widget',
      'status: active',
      'story_count: 1',
      'req_count: 2',
      '---',
      '',
      '## US-1: A story [P0]',
      '',
      '#### REQ-WIDGET-001: first',
      'Body one.',
      '',
      '#### REQ-WIDGET-002: second',
      'Body two.',
      '',
    ].join('\n');

    async function seedSpec(): Promise<void> {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'spec-show-test' }),
      );
      await runCli(['init', '--name', 'spec-show-test', '--agents', 'claude']);
      const featuresDir = path.join(tmpDir, 'prospec/specs/features');
      await fs.promises.mkdir(featuresDir, { recursive: true });
      await fs.promises.writeFile(path.join(featuresDir, 'widget.md'), SPEC);
    }

    it('should print only the requested requirement, under its story heading', async () => {
      await seedSpec();
      const { stdout, stderr, exitCode } = await runCli([
        'spec',
        'show',
        'widget',
        '--req',
        'REQ-WIDGET-002',
      ]);
      expect(exitCode).toBe(0);
      expect(stderr).toBe('');
      expect(stdout).toBe(
        '## US-1: A story [P0]\n\n#### REQ-WIDGET-002: second\nBody two.\n',
      );
    });

    it('should exit non-zero and name an unmatched selector on stderr', async () => {
      await seedSpec();
      const { stdout, stderr, exitCode } = await runCli([
        'spec',
        'show',
        'widget',
        '--req',
        'REQ-WIDGET-001,REQ-WIDGET-404',
      ]);
      // The hit is still printed: a partial answer plus a named miss beats both a
      // silent empty success and discarding what did resolve.
      expect(exitCode).toBe(1);
      expect(stdout).toContain('#### REQ-WIDGET-001: first');
      expect(stderr).toContain('REQ-WIDGET-404');
    });

    it('should print the whole spec when no selector is given', async () => {
      await seedSpec();
      const { stdout, exitCode } = await runCli(['spec', 'show', 'widget']);
      expect(exitCode).toBe(0);
      expect(stdout).toBe(SPEC);
    });

    it('should refuse a selector flag that carries no usable id', async () => {
      await seedSpec();
      for (const empty of ['', ',', '  ']) {
        const { stdout, stderr, exitCode } = await runCli([
          'spec',
          'show',
          'widget',
          '--req',
          empty,
        ]);
        // Falling through to the whole-spec branch printed the entire capability
        // record with exit 0 — the read this command replaces, and exactly the
        // argument a station loop builds from an empty REQ list.
        expect(exitCode, JSON.stringify(empty)).not.toBe(0);
        expect(stdout, JSON.stringify(empty)).not.toContain('#### REQ-WIDGET-001');
        expect(stderr, JSON.stringify(empty)).toMatch(/no usable id/i);
      }
    });

    it('should refuse an absent feature and name the ones that exist', async () => {
      await seedSpec();
      const { stderr, exitCode } = await runCli(['spec', 'show', 'nope']);
      expect(exitCode).not.toBe(0);
      expect(stderr).toContain('widget');
    });
  });

  describe('prospec change status — Gate C (implemented requires code tasks)', () => {
    async function setup(): Promise<void> {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'gatec-test' }),
      );
      await runCli(['init', '--name', 'gatec-test', '--agents', 'claude']);
      await runCli(['change', 'story', 'feat-c', '--no-related-modules', '--description', 'x']);
      await authorPremise('feat-c');
      await enterQuickTasks(tmpDir, 'feat-c');
    }
    const tasksPath = (): string =>
      path.join(tmpDir, '.prospec', 'changes', 'feat-c', 'tasks.md');

    it('refuses `change status implemented` while a code task is unchecked', async () => {
      await setup();
      await fs.promises.writeFile(tasksPath(), '- [x] T1 done ~5 lines\n- [ ] T2 pending ~5 lines\n');
      const { exitCode, stderr } = await runCli(['change', 'status', 'implemented']);
      expect(exitCode).toBe(1);
      expect(stderr).toContain('1/2 code tasks');
    });

    it('allows it once every code task is checked', async () => {
      await setup();
      await fs.promises.writeFile(tasksPath(), '- [x] T1 done ~5 lines\n- [x] T2 done ~5 lines\n');
      const { exitCode } = await runCli(['change', 'status', 'implemented']);
      expect(exitCode).toBe(0);
    });
  });

  describe('prospec archive', () => {
    async function writeVerifiedChange(name: string): Promise<void> {
      const changeDir = path.join(tmpDir, '.prospec', 'changes', name);
      await fs.promises.mkdir(changeDir, { recursive: true });
      await fs.promises.writeFile(
        path.join(changeDir, 'metadata.yaml'),
        `name: ${name}\ncreated_at: 2026-07-01T00:00:00.000Z\nstatus: verified\nscale: standard\nrelated_modules: [lib]\nquality_log:\n  - skill: prospec-verify\n    date: 2026-07-01\n    result: PASS\n    warnings: []\n    grade: S\n`,
      );
      await fs.promises.writeFile(
        path.join(changeDir, 'proposal.md'),
        '# Proposal\n\n## User Story\n\nAs a dev, I want X, so that Y.\n',
      );
      await fs.promises.writeFile(
        path.join(changeDir, 'delta-spec.md'),
        '# Delta Spec\n\n## ADDED\n\n### REQ-LIB-001: New helper\n\n**Feature:** alpha\n**Story:** US-1\n\n**Description:**\nDetails.\n\n---\n',
      );
      await fs.promises.writeFile(path.join(changeDir, 'tasks.md'), '- [x] T1 do it ~5 lines\n');
    }

    beforeEach(async () => {
      await fs.promises.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'archive-test' }),
      );
      await runCli(['init', '--name', 'archive-test', '--agents', 'claude']);
      await fs.promises.writeFile(
        path.join(tmpDir, 'prospec', 'ai-knowledge', 'module-map.yaml'),
        'modules:\n  - name: lib\n    paths:\n      - src/lib\n    keywords: []\n    last_verified: 2026-07-01T00:00:00.000Z\n',
      );
      await fs.promises.mkdir(path.join(tmpDir, 'prospec', 'ai-knowledge', 'modules', 'lib'), {
        recursive: true,
      });
      await fs.promises.writeFile(
        path.join(tmpDir, 'prospec', 'ai-knowledge', 'modules', 'lib', 'README.md'),
        '# lib\n',
      );
    });

    it('restricts pending discovery to a read-only unnamed preview', async () => {
      const empty = await runCli(['archive', '--pending', '--dry-run']);
      expect(empty.exitCode, empty.stderr).toBe(0);
      expect(empty.stdout).toContain('0 total · 0 blocked · 0 stale');
      await writeVerifiedChange('feat-x');
      await recordCliEvidence(tmpDir, 'feat-x');
      for (const args of [
        ['--pending'], ['--pending', '--dry-run', 'feat-x'], ['--dry-run', '--allow-incomplete', '--pending'],
        ['--pending', 'finalize', 'feat-x'], ['finalize', 'feat-x', '--pending'],
      ]) {
        const invalid = await runCli(['archive', ...args]);
        expect(invalid.exitCode, args.join(' ')).toBe(1);
        expect(invalid.stderr).toContain('--pending');
      }
      const ready = await runCli(['archive', '--dry-run', '--pending']);
      expect(ready.exitCode, ready.stderr).toBe(0);
      expect(ready.stdout).toContain('ready feat-x');
      await writeVerifiedChange('feat-y');
      const conflict = await runCli(['archive', '--pending', '--dry-run']);
      expect(conflict.exitCode).toBe(1);
      expect(conflict.stdout).toContain('2 total · 2 blocked · 0 stale');
      expect(conflict.stderr).toMatch(/REQ-LIB-001.*feat-x.*feat-y/);
      expect(fs.existsSync(path.join(tmpDir, '.prospec', 'archive'))).toBe(false);
    });

    it('rejects invalid merge mappings and discovery or finalize combinations before writes', async () => {
      await writeVerifiedChange('feat-x');
      await recordCliEvidence(tmpDir, 'feat-x');
      const oid = 'a'.repeat(40);
      const mapping = ['--merged', `feat-x=${oid}`];
      for (const args of [
        ['feat-x', '--merged', ''], ['feat-x', '--merged', 'feat-x=abcdef'],
        ['feat-x', '--merged', `other=${oid}`], ['feat-x', ...mapping, ...mapping],
        ['--pending', '--dry-run', ...mapping],
        [...mapping, 'finalize', 'feat-x'], ['finalize', 'feat-x', ...mapping],
      ]) {
        const result = await runCli(['archive', ...args]);
        expect(result.exitCode, args.join(' ')).toBe(1);
        expect(result.stderr).toContain('--merged');
        expect(result.stderr).not.toContain('unknown option');
      }
      expect(fs.existsSync(path.join(tmpDir, '.prospec/changes/feat-x'))).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, '.prospec/archive'))).toBe(false);
    });

    it('reports both merge decisions on stderr after publication even under quiet', async () => {
      await writeVerifiedChange('feat-x');
      await recordCliEvidence(tmpDir, 'feat-x');
      fs.mkdirSync(path.join(tmpDir, 'prospec/specs/product.md'), { recursive: true });
      const mapping = 'feat-x=' + 'a'.repeat(40);
      const result = await runCli(['archive', 'feat-x', '--merged', mapping, '--quiet']);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(mapping);
      expect(result.stderr).toContain('review: not reused');
      expect(result.stderr).toContain('test: not reused');
      expect(result.stderr).toContain('Do not replay');
      expect(fs.readdirSync(path.join(tmpDir, '.prospec/archive'))).toHaveLength(1);
    });

    it('reports each merge mapping separately and preserves ordinary admission', async () => {
      await writeVerifiedChange('feat-x');
      await recordCliEvidence(tmpDir, 'feat-x');
      const x = 'a'.repeat(40);
      const y = 'b'.repeat(64);
      const args = ['archive', 'feat-x', '--merged', `feat-x=${x}`];
      const preview = await runCli([...args, 'missing', '--merged', `missing=${y}`, '--dry-run']);
      expect(preview.exitCode).toBe(1);
      expect(preview.stdout).toContain(`feat-x=${x}`);
      expect(preview.stdout).toContain('review: not reused');
      expect(preview.stdout).toContain('test: not reused');
      expect(preview.stderr).toContain(`missing=${y}`);
      expect(preview.stderr).not.toContain(x);
      const actual = await runCli(args);
      expect(actual.exitCode, actual.stderr).toBe(0);
      expect(actual.stdout).toContain(`feat-x=${x}`);
      expect(actual.stdout).toContain('archived feat-x');
    });

    it('previews every mutation with --dry-run and writes nothing', async () => {
      await writeVerifiedChange('feat-x');

      await recordCliEvidence(tmpDir, 'feat-x');
      const { stdout, stderr, exitCode } = await runCli(['archive', 'feat-x', '--dry-run']);
      expect(exitCode, stderr).toBe(0);
      expect(stdout).toContain('Dry-run — nothing was written');
      expect(stdout).toContain('feat-x');
      expect(stdout).toContain('summary.md');
      expect(fs.existsSync(path.join(tmpDir, '.prospec', 'changes', 'feat-x'))).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, '.prospec', 'archive'))).toBe(false);
    });

    it('archives a verified change and syncs Feature Specs', async () => {
      await writeVerifiedChange('feat-x');

      await recordCliEvidence(tmpDir, 'feat-x');
      const { stdout, stderr, exitCode } = await runCli(['archive', 'feat-x']);
      expect(exitCode, stderr).toBe(0);
      expect(stdout).toContain('archived feat-x');
      expect(fs.existsSync(path.join(tmpDir, '.prospec', 'changes', 'feat-x'))).toBe(false);
      const today = new Date().toISOString().slice(0, 10);
      const archiveDir = path.join(tmpDir, '.prospec', 'archive', `${today}-feat-x`);
      expect(fs.existsSync(path.join(archiveDir, 'summary.md'))).toBe(true);
      const meta = await fs.promises.readFile(path.join(archiveDir, 'metadata.yaml'), 'utf-8');
      expect(meta).toContain('status: archived');
      expect(
        fs.existsSync(path.join(tmpDir, 'prospec', 'specs', 'features', 'alpha.md')),
      ).toBe(true);
    });

    // Spec-loss guards, end to end (REQ-CLI-034). Asserted through the real
    // compiled CLI because the thing under test is the exit code and the bytes on
    // disk — neither is observable from the service's return value alone.
    async function writeLossyChange(name: string, specBlock: string): Promise<void> {
      await writeVerifiedChange(name);
      const featuresDir = path.join(tmpDir, 'prospec', 'specs', 'features');
      await fs.promises.mkdir(featuresDir, { recursive: true });
      await fs.promises.writeFile(
        path.join(featuresDir, 'alpha.md'),
        `---\nfeature: alpha\nstatus: active\nlast_updated: 2026-01-01\n---\n\n# alpha\n\n## User Stories\n\n### US-1: a story\n\n#### REQ-LIB-002: existing\nOld body.\n- WHEN a happens, THEN b follows\n\n---\n\n## Edge Cases\n\n- none\n`,
      );
      await fs.promises.writeFile(
        path.join(tmpDir, '.prospec', 'changes', name, 'delta-spec.md'),
        `# Delta Spec\n\n## MODIFIED\n\n### REQ-LIB-002: existing\n\n**Feature:** alpha\n**Story:** US-1\n\n**Spec:**\n${specBlock}\n\n**Priority:** High\n\n---\n`,
      );
      await recordCliEvidence(tmpDir, name);
    }

    const alphaSpec = (): string =>
      fs.readFileSync(path.join(tmpDir, 'prospec', 'specs', 'features', 'alpha.md'), 'utf-8');

    it.each([true, false])('refuses an unclosed target before moving the change (dryRun=%s)', async (dryRun) => {
      await writeVerifiedChange('feat-fence');
      const specFile = path.join(tmpDir, 'prospec/specs/features/alpha.md');
      const original = '---\nfeature: alpha\n---\n\n### US-1\n\n~~~md\n## Change History\n';
      await fs.promises.mkdir(path.dirname(specFile), { recursive: true });
      await fs.promises.writeFile(specFile, original);
      await recordCliEvidence(tmpDir, 'feat-fence');
      const metadataPath = path.join(tmpDir, '.prospec/changes/feat-fence/metadata.yaml');
      const metadataBefore = await fs.promises.readFile(metadataPath, 'utf8');
      const { exitCode, stderr } = await runCli(['archive', 'feat-fence', ...(dryRun ? ['--dry-run'] : [])]);
      expect(exitCode).toBe(1);
      expect(stderr).toContain('unclosed code fence');
      expect(stderr).toContain('alpha.md');
      expect(stderr).toContain('close the fence');
      expect(await fs.promises.readFile(specFile, 'utf8')).toBe(original);
      expect(await fs.promises.readFile(metadataPath, 'utf8')).toBe(metadataBefore);
      expect(fs.existsSync(path.join(tmpDir, '.prospec/archive'))).toBe(false);
    });

    it('exits 1 and leaves the feature spec untouched when a bullet would be dropped', async () => {
      await writeLossyChange('feat-loss', 'A new body that restates nothing.');
      const before = alphaSpec();

      const { stderr, exitCode } = await runCli(['archive', 'feat-loss']);
      expect(exitCode).toBe(1);
      expect(stderr).toContain('- WHEN a happens, THEN b follows');
      expect(alphaSpec()).toBe(before);
    });

    it('exits 1 on --dry-run too — a clean preview must mean a clean run', async () => {
      await writeLossyChange('feat-loss', 'A new body that restates nothing.');
      const { exitCode } = await runCli(['archive', 'feat-loss', '--dry-run']);
      expect(exitCode).toBe(1);
    });

    it('exits 1 and writes nothing when a landing block is truncated by a foreign label', async () => {
      await writeLossyChange(
        'feat-trunc',
        'A new body.\n\n**Scenarios:**\n- WHEN a happens, THEN b follows',
      );
      const before = alphaSpec();

      const { stderr, exitCode } = await runCli(['archive', 'feat-trunc']);
      expect(exitCode).toBe(1);
      expect(stderr).toContain('Scenarios');
      expect(alphaSpec()).toBe(before);
    });

    // issue #409: a REQ heading pasted under `**Spec:**` ends the block before any
    // text. It used to graduate as pending convergence after the feature commit.
    it.each([false, true])('exits 1 and moves nothing when a **Spec:** block holds only a pasted REQ heading (dryRun=%s)', async (dryRun) => {
      await writeLossyChange('feat-empty', '#### REQ-LIB-002: existing\nNew body.\n- WHEN a happens, THEN b follows');
      const before = alphaSpec();

      const { stderr, exitCode } = await runCli(['archive', 'feat-empty', ...(dryRun ? ['--dry-run'] : [])]);
      expect(exitCode).toBe(1);
      expect(stderr).toContain('REQ-LIB-002');
      expect(stderr).toContain('`**Spec:**` block holds no content');
      expect(stderr).toContain('#### REQ-LIB-002: existing');
      expect(alphaSpec()).toBe(before);
      expect(fs.existsSync(path.join(tmpDir, '.prospec', 'changes', 'feat-empty'))).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, '.prospec', 'archive'))).toBe(false);
    });

    // The recovery path, end to end (REQ-CLI-034). Holding the feature-spec write
    // is only half a guard: the first implementation held it AFTER the bundle had
    // moved and the change was stamped `archived`, so the remedy the CLI printed
    // was unreachable and the REQ could never land. The verdict now runs before
    // anything moves, which makes "fix the block and re-run" literally true.
    it('leaves the change in place — nothing archived — when the sync would lose text', async () => {
      await writeLossyChange('feat-recover', 'A new body that restates nothing.');

      const { exitCode } = await runCli(['archive', 'feat-recover']);
      expect(exitCode).toBe(1);
      expect(fs.existsSync(path.join(tmpDir, '.prospec', 'changes', 'feat-recover'))).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, '.prospec', 'archive'))).toBe(false);
      const meta = await fs.promises.readFile(
        path.join(tmpDir, '.prospec', 'changes', 'feat-recover', 'metadata.yaml'),
        'utf-8',
      );
      expect(meta).toContain('status: verified');
      expect(meta).not.toContain('status: archived');
    });

    it('archives cleanly on the re-run after the delta-spec is fixed', async () => {
      await writeLossyChange('feat-recover', 'A new body that restates nothing.');
      expect((await runCli(['archive', 'feat-recover'])).exitCode).toBe(1);

      // The remedy the CLI printed: declare the removal, then re-run. No hand-moving.
      const deltaPath = path.join(tmpDir, '.prospec', 'changes', 'feat-recover', 'delta-spec.md');
      const delta = await fs.promises.readFile(deltaPath, 'utf-8');
      await fs.promises.writeFile(
        deltaPath,
        delta.replace(
          '**Priority:** High',
          '**Dropped:**\n- WHEN a happens, THEN b follows\n\n**Priority:** High',
        ),
      );

      await mergeCliReview(tmpDir, 'feat-recover');
      await runCli(['check', '--change', 'feat-recover', '--record-review']);
      const { exitCode, stderr } = await runCli(['archive', 'feat-recover']);
      expect(exitCode, stderr).toBe(0);
      expect(alphaSpec()).toContain('A new body that restates nothing.');
      expect(fs.existsSync(path.join(tmpDir, '.prospec', 'changes', 'feat-recover'))).toBe(false);
    });

    it('exits 0 and writes once the drop is declared deliberate', async () => {
      await writeLossyChange(
        'feat-declared',
        'A new body that restates nothing.\n\n**Dropped:**\n- WHEN a happens, THEN b follows',
      );

      const { exitCode, stderr } = await runCli(['archive', 'feat-declared']);
      expect(exitCode, stderr).toBe(0);
      expect(alphaSpec()).toContain('A new body that restates nothing.');
    });

    it('refuses a non-verified named target with exit 1', async () => {
      const changeDir = path.join(tmpDir, '.prospec', 'changes', 'feat-y');
      await fs.promises.mkdir(changeDir, { recursive: true });
      await fs.promises.writeFile(
        path.join(changeDir, 'metadata.yaml'),
        'name: feat-y\ncreated_at: 2026-07-01T00:00:00.000Z\nstatus: tasks\nscale: quick\n',
      );

      const { stderr, exitCode } = await runCli(['archive', 'feat-y']);
      expect(exitCode).toBe(1);
      expect(stderr).toContain('refused feat-y');
      expect(fs.existsSync(changeDir)).toBe(true);
    });

    it('requires at least one change name', async () => {
      const { exitCode, stderr } = await runCli(['archive']);
      expect(exitCode).not.toBe(0);
      expect(stderr).toContain('names');
    });
  });

  describe('prospec knowledge generate (removed, issue #107)', () => {
    it('is no longer a command — content generation is /prospec-knowledge-generate judgment work', async () => {
      await fs.promises.writeFile(path.join(tmpDir, '.prospec.yaml'), 'project:\n  name: t\n');
      const { exitCode, stderr } = await runCli(['knowledge', 'generate']);
      expect(exitCode).not.toBe(0);
      expect(stderr).toContain("unknown command 'generate'");
    });
  });

});

it('refuses to start promotion with unresolved markers and leaves the draft intact', async () => {
  await runCli(['init', '--name', 'demo', '--agents', 'codex']);
  const dir = path.join(tmpDir, '.prospec/changes/widgets');
  const draft = '**Feature:** widget\n**Story:** US-1\n[NEEDS CLARIFICATION]';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'backfill-draft.md'), draft);
  const result = await runCli(['change', 'story', 'widgets', '--from-backfill-draft', '--related-module', 'widgets']);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('clarification');
  expect(fs.readdirSync(dir)).toEqual(['backfill-draft.md']);
  expect(fs.readFileSync(path.join(dir, 'backfill-draft.md'), 'utf8')).toBe(draft);
});
