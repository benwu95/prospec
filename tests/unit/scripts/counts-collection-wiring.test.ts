import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { gitIn } from '../../helpers/git-fixture.js';
import { usePrivateTmpdir } from '../../helpers/private-tmpdir.js';
import { workTreeDigest } from '../../../scripts/counts/report-source.js';

vi.setConfig({ testTimeout: 90_000 });

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const tmp = usePrivateTmpdir('counts-collection');

function fixture(source: string, options: { stamped?: boolean; check?: boolean } = {}) {
  const root = fs.mkdtempSync(path.join(tmp, 'repo-'));
  const at = (name: string) => path.join(root, name);
  for (const dir of ['scripts', 'tests/unit', 'docs/reference', 'src/templates']) {
    fs.mkdirSync(at(dir), { recursive: true });
  }
  fs.copyFileSync(path.join(repo, 'scripts/sync-counts.ts'), at('scripts/sync-counts.ts'));
  fs.copyFileSync(path.join(repo, 'tests/helpers/private-tmpdir.ts'), at('tests/private-tmpdir.ts'));
  for (const dir of ['scripts/counts', 'node_modules']) {
    fs.symlinkSync(path.join(repo, dir), at(dir), 'junction');
  }
  fs.writeFileSync(at('.gitignore'), '/node_modules\n/scripts/counts\n/vitest-report.json\n');
  fs.writeFileSync(at('package.json'), JSON.stringify({ type: 'module', scripts: { test: 'exit 99' } }));
  fs.writeFileSync(at('vitest.config.ts'), "export default { test: { include: ['tests/**/*.test.ts'] } };");
  fs.writeFileSync(at('tests/unit/a.test.ts'), source);
  fs.writeFileSync(at('src/templates/one.hbs'), '');
  fs.writeFileSync(at('vitest-report.json'), 'truncated');
  fs.writeFileSync(at('README.md'), 'badge/tests-999%20total');
  fs.writeFileSync(at('docs/reference/cli-reference.md'), 'Handlebars templates (999 .hbs files)');
  gitIn(root, 'init', '-q');
  gitIn(root, 'add', '-A');
  if (options.stamped) {
    const digest = workTreeDigest(root);
    if ('reason' in digest) throw new Error(digest.reason);
    fs.writeFileSync(at('vitest-report.json'), JSON.stringify({
      prospecCounts: { workTreeDigest: digest.digest },
      testResults: [{ name: at('tests/unit/a.test.ts'), assertionResults: [{}, {}] }],
    }));
  }
  const read = (file: string) => fs.readFileSync(at(file), 'utf8');
  const contents = () => [read('README.md'), read('docs/reference/cli-reference.md'), read('vitest-report.json')];
  const before = contents();
  const args = ['--import', 'tsx', 'scripts/sync-counts.ts'];
  if (options.check) args.push('--check');
  const run = spawnSync(process.execPath, args, {
    cwd: root, encoding: 'utf8', timeout: 60_000,
  });
  return { before, after: contents(), status: run.status, out: run.stdout + run.stderr, ran: fs.existsSync(at('ran')) };
}

it('collects nested skipped and parameterized cases without creating fixtures, running callbacks or replacing the report', () => {
  const result = fixture(`
    import { describe, it } from 'vitest';
    import { writeFileSync } from 'node:fs';
    import { usePrivateTmpdir } from '../private-tmpdir.js';
    usePrivateTmpdir('collect-only');
    describe('nested', () => {
      it.skip('skipped', () => {});
      it.each([1, 2])('case %i', () => writeFileSync('ran', 'yes'));
    });
  `);
  expect(result.status, result.out).toBe(0);
  expect(result.ran).toBe(false);
  expect(fs.readdirSync(tmp).filter(name => name.startsWith('prospec-test-collect-only-'))).toEqual([]);
  expect(result.after).toEqual(['badge/tests-3%20total', 'Handlebars templates (1 .hbs files)', 'truncated']);
});

it('writes from a valid report without loading the test module', () => {
  const result = fixture("throw new Error('unexpected collection')", { stamped: true });
  expect(result.status, result.out).toBe(0);
  expect(result.after).toEqual(['badge/tests-2%20total', 'Handlebars templates (1 .hbs files)', result.before[2]]);
});

it('checks without --from through the queue on a miss and keeps documents unchanged', () => {
  const result = fixture("throw new Error('unexpected collection')", { check: true });
  expect(result.status, result.out).toBe(1);
  expect(result.out).toContain('running `pnpm test` once under the repository test queue');
  expect(result.out).toContain('the queued run left no usable report');
  expect(result.after).toEqual(result.before);
});

it.each([
  ['suite error', "describe('broken', () => { throw new Error('collection sentinel'); });"],
  ['unhandled rejection', "Promise.reject(new Error('collection sentinel'));"],
])('stops before either document changes on a real %s', (_, failure) => {
  const result = fixture(`
    import { describe, it } from 'vitest';
    it('valid', () => {});
    ${failure}
  `);
  expect(result.status, result.out).toBe(1);
  expect(result.out).toContain('collection sentinel');
  expect(result.after).toEqual(result.before);
});
