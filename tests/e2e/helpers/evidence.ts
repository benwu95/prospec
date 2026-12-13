import * as fs from 'node:fs';
import path from 'node:path';
import { parseDocument } from 'yaml';
import { gitIn } from '../../helpers/git-fixture.js';
import { runCliInProcess } from './run-cli.js';

export function configureEvidenceInputs(cwd: string): string {
  const configPath = path.join(cwd, '.prospec.yaml');
  const config = parseDocument(fs.readFileSync(configPath, 'utf8'));
  config.setIn(['tech_stack', 'test_command'], `${process.execPath} suite.cjs`);
  fs.writeFileSync(configPath, config.toString());
  fs.writeFileSync(path.join(cwd, 'prospec/CONSTITUTION.md'), '# Constitution\n\n## Principles\n\n### [MUST] Tests\n\n**Description**: Test behavior.\n\n**Verify**: Tests pass.\n');
  fs.writeFileSync(path.join(cwd, 'suite.cjs'), 'process.exitCode = 0;\n');
  const knowledge = path.join(cwd, 'prospec/ai-knowledge');
  fs.mkdirSync(knowledge, { recursive: true });
  if (!fs.existsSync(path.join(knowledge, 'module-map.yaml'))) {
    fs.writeFileSync(path.join(knowledge, 'module-map.yaml'), 'modules: []\n');
  }
  return knowledge;
}

/** Build real current evidence through command entry; saved reports are never a shortcut. */
export async function recordCliEvidence(cwd: string, change: string, options: { mergeReview?: boolean } = {}): Promise<void> {
  gitIn(cwd, 'init', '-q');
  const knowledge = configureEvidenceInputs(cwd);
  fs.writeFileSync(path.join(cwd, '.prospec/changes', change, 'tasks.md'), '- [x] T1 Fixture complete\n');
  // Knowledge is stamped inside the repository, before the evidence is recorded, so each
  // module carries the source digest the freshness rule compares against.
  const modules = (parseDocument(fs.readFileSync(path.join(knowledge, 'module-map.yaml'), 'utf8')).toJS() as
    { modules?: Array<{ name: string }> }).modules ?? [];
  gitIn(cwd, 'add', '.');
  if (modules.length > 0) {
    const stamped = await runCliInProcess(['knowledge', 'verify', ...modules.map((m) => m.name)], { cwd });
    if (stamped.exitCode !== 0) throw new Error(`knowledge verify: ${stamped.stderr}\n${stamped.stdout}`);
  }
  gitIn(cwd, 'add', '.');
  gitIn(cwd, 'commit', '--allow-empty', '-qm', 'fixture inputs');
  const tests = ['check', '--change', change, '--record-tests'];
  const setup: string[][] = [];
  if (options.mergeReview) {
    const findings = path.join(cwd, '.prospec/changes', change, 'findings.json');
    fs.writeFileSync(findings, '[]');
    setup.push(tests, ['review', 'merge', '--change', change, '--findings', findings, '--round', '1']);
  }
  for (const args of [
    ...setup,
    ['change', 'log', '--change', change, '--skill', 'prospec-review', '--result', 'PASS'],
    ['check', '--change', change, '--record-review', '--graded-by', 'fresh-subagent'],
    ...(options.mergeReview ? [] : [tests]),
  ]) {
    const result = await runCliInProcess(args, { cwd });
    if (result.exitCode !== 0) throw new Error(`${args.join(' ')}: ${result.stderr}\n${result.stdout}`);
  }
}
