/**
 * The git adapter of the delegation path (REQ-LIB-090). Reads of the main
 * repository go through a closed set of reading subcommands, run with optional
 * locks disabled and with the repository-selecting environment removed, so "the
 * CLI only reads git" is checked at run time instead of only stated. The snapshot builder's other git calls go
 * through `gitSnapshot`, which only acts on a snapshot under the temporary directory.
 *
 * The allowlist stays separate from `drift-sources`' evidence writers. Delegation
 * combines these reads with its read-only capture and path helpers, selecting
 * preservation membership explicitly for `computeChangeState`. The shared index
 * reader also serves project listings with each consumer's environment policy;
 * submodule listings use the fixed environment because their cwd is another
 * repository.
 * The knowledge-size ratchet's case-insensitive index listing uses `readIndexEntries`:
 * it keeps the caller's repository selection and clears only `PATHSPEC_ENV`, so the
 * `:(icase,literal)` magic stays intact.
 *
 * `GIT_READ_TIMEOUT_MS` and `failureLine` are shared beyond the delegation path; the
 * CLI entry's work-tree probe uses them, and this module imports only Node built-ins
 * so that probe stays out of the drift engine's load graph.
 */
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export const GIT_READ_SUBCOMMANDS = ['rev-parse', 'ls-files', 'for-each-ref', 'status', 'symbolic-ref', 'reflog', 'diff', 'worktree'] as const;
export type GitReadSubcommand = (typeof GIT_READ_SUBCOMMANDS)[number];

/** What building a snapshot needs beyond reads — each run against the snapshot only. */
export const GIT_SNAPSHOT_SUBCOMMANDS = ['clone', 'config', 'remote', 'checkout'] as const;
export type GitSnapshotSubcommand = (typeof GIT_SNAPSHOT_SUBCOMMANDS)[number];

export const SNAPSHOT_PREFIX = 'prospec-snapshot-';

/** Variables that change how a pathspec is read (`GIT_LITERAL_PATHSPECS=1` turns the
 *  whole-index pathspec `:/` into a literal file name that matches nothing). */
export const PATHSPEC_ENV = ['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS'] as const;

/** Variables that point git at another repository, index or object store, and the pathspec ones. */
const REPOSITORY_SELECTING_ENV = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
  ...PATHSPEC_ENV,
] as const;

const SYMBOLIC_REF_READ_OPTIONS = new Set(['-q', '--short']);
/** `reflog show` is `log -g`: of log's options only a format is admitted (`--output=<file>` writes). */
const REFLOG_SHOW_OPTION = /^--format=/;
export const GIT_READ_MAX_BUFFER = 256 * 1024 * 1024;
/** A submodule change is always its short `Subproject commit` form, never hidden by an ignore setting. */
export const PRESERVATION_DIFF_FLAGS = ['--binary', '--full-index', '--no-ext-diff', '--no-textconv', '--no-renames', '--submodule=short', '--ignore-submodules=none'] as const;

// GIT_CONFIG redirects only the config subcommand. Evidence probes must see the
// same configuration as checkout, including GIT_CONFIG_GLOBAL and command overrides.
export function gitConfigEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = { ...source };
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() === 'GIT_CONFIG') delete env[key];
  }
  return env;
}

/** The inherited environment without the repository-selecting variables, plus `extra`. */
export function fixedGitEnv(extra: Readonly<Record<string, string>> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of REPOSITORY_SELECTING_ENV) delete env[name];
  return { ...env, ...extra };
}

/**
 * Run a synchronous `drift-sources` read — whose git calls inherit `process.env` —
 * with the repository-selecting variables removed from `process.env`, restoring
 * them afterwards, so an inherited `GIT_DIR` cannot redirect it either.
 */
export function withFixedGitEnv<T>(read: () => T): T {
  const saved = REPOSITORY_SELECTING_ENV.map((name) => [name, process.env[name]] as const);
  for (const name of REPOSITORY_SELECTING_ENV) delete process.env[name];
  try {
    return read();
  } finally {
    for (const [name, value] of saved) if (value !== undefined) process.env[name] = value;
  }
}

function assertReadInvocation(sub: string, args: readonly string[]): void {
  if (!(GIT_READ_SUBCOMMANDS as readonly string[]).includes(sub)) {
    throw new Error(`git ${sub} is not a read-only subcommand of the delegation path`);
  }
  if (sub === 'worktree' && (args.length !== 3 || args[0] !== 'list' || args[1] !== '--porcelain' || args[2] !== '-z')) {
    throw new Error('git worktree only permits list --porcelain -z');
  }
  if (sub === 'diff') {
    const separator = args.indexOf('--');
    const expected = [...PRESERVATION_DIFF_FLAGS, ...(args.includes('--cached') ? ['--cached', 'HEAD'] : [])];
    if (separator !== expected.length || !expected.every((arg, i) => args[i] === arg) || args.length <= separator + 1) {
      throw new Error('git diff requires the fixed read-only preservation options and a pathspec');
    }
  }
  if (sub === 'symbolic-ref') {
    const options = args.filter((arg) => arg.startsWith('-'));
    const refs = args.filter((arg) => !arg.startsWith('-'));
    // `-d`/`--delete` with one ref, or a second ref argument, writes a symbolic ref.
    if (options.some((option) => !SYMBOLIC_REF_READ_OPTIONS.has(option)) || refs.length !== 1) {
      throw new Error(`git symbolic-ref ${args.join(' ')} is not the read form (one ref, only -q or --short)`);
    }
  }
  if (sub === 'reflog') {
    if (args[0] !== 'show') {
      // `reflog delete` and `reflog expire` rewrite the reflog.
      throw new Error(`git reflog ${args.join(' ')} is not \`reflog show\``);
    }
    const option = args.slice(1).find((arg) => arg.startsWith('-') && arg !== '--' && !REFLOG_SHOW_OPTION.test(arg));
    if (option !== undefined) {
      throw new Error(`git reflog show ${option} is not an option of the read form (only --format=<format>)`);
    }
  }
}

/** Run one allowlisted git read in `cwd`; anything outside the set throws before a process starts. */
export function gitRead(cwd: string, sub: GitReadSubcommand, args: readonly string[] = []): string {
  return gitReadBuffer(cwd, sub, args).toString('utf8');
}

/** Upper bound on one git read; the source digest's work-tree recording and the CLI entry's work-tree probe share it. */
export const GIT_READ_TIMEOUT_MS = 30_000;

/**
 * The one line of a failure worth naming: git's own `fatal:`/`error:` line when the
 * message carries one (a spawned git's message is `Command failed: …` followed by
 * its stderr), else the first line.
 */
export function failureLine(message: string): string {
  const lines = message.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  return lines.find((line) => /^(?:fatal|error):/.test(line)) ?? lines[0] ?? 'unreadable';
}

/** Preserve raw patch bytes; reads are bounded and never return a partial capture. */
export function gitReadBuffer(cwd: string, sub: GitReadSubcommand, args: readonly string[] = []): Buffer {
  assertReadInvocation(sub, args);
  return execFileSync('git', ['--no-optional-locks', sub, ...args], {
    cwd,
    stdio: 'pipe',
    env: fixedGitEnv(),
    maxBuffer: GIT_READ_MAX_BUFFER,
    timeout: GIT_READ_TIMEOUT_MS,
  });
}

/**
 * One allowlisted git read whose NUL-separated output is decoded losslessly into
 * records (the same decoding `drift-sources` applies to its own listings), so a
 * path that UTF-8 cannot represent fails closed instead of being altered.
 */
export function gitReadRecords(cwd: string, sub: GitReadSubcommand, args: readonly string[] = []): string[] {
  return decodeGitRecords(gitReadBuffer(cwd, sub, args));
}

export function decodeGitRecords(raw: Buffer): string[] {
  const decoded = raw.toString('utf8');
  if (!Buffer.from(decoded).equals(raw)) throw new Error('Git output cannot be represented losslessly');
  if (decoded !== '' && !decoded.endsWith('\0')) throw new Error('Incomplete NUL Git capture');
  return decoded === '' ? [] : decoded.slice(0, -1).split('\0');
}

export interface IndexReadOptions {
  decoding: 'strict' | 'skip';
  showAssumeUnchanged?: boolean;
  recurseSubmodules?: boolean;
  pathspecs?: readonly string[];
  includeUntracked?: boolean;
  env?: NodeJS.ProcessEnv;
  noOptionalLocks?: boolean;
  timeout?: number;
  killSignal?: NodeJS.Signals;
}

/** Inherits process.env when env is omitted; removes only PATHSPEC_ENV from the
 *  selected environment, preserving caller-selected repositories and indexes. */
export function readIndexEntries(cwd: string, options: IndexReadOptions): string[] {
  if (options.pathspecs?.length === 0) return [];
  const env = { ...(options.env ?? process.env) };
  for (const name of PATHSPEC_ENV) delete env[name];
  const raw = execFileSync('git', [
    ...(options.noOptionalLocks ? ['--no-optional-locks'] : []),
    'ls-files', '-z', '-t', ...(options.showAssumeUnchanged ? ['-v'] : []), '--stage', '--cached',
    ...(options.recurseSubmodules ? ['--recurse-submodules'] : []),
    ...(options.includeUntracked ? ['--others', '--exclude-standard'] : []),
    ...(options.pathspecs === undefined ? [] : ['--', ...options.pathspecs]),
  ], {
    cwd, env, stdio: 'pipe', timeout: options.timeout ?? GIT_READ_TIMEOUT_MS, maxBuffer: GIT_READ_MAX_BUFFER,
    ...(options.killSignal === undefined ? {} : { killSignal: options.killSignal }),
  });
  if (raw.length > 0 && raw[raw.length - 1] !== 0) throw new Error('Incomplete NUL Git capture');
  const entries: string[] = [];
  let start = 0;
  for (let end = 0; end < raw.length; end++) {
    if (raw[end] !== 0) continue;
    const record = raw.subarray(start, end);
    start = end + 1;
    const decoded = record.toString('utf8');
    if (!Buffer.from(decoded).equals(record)) {
      if (options.decoding === 'strict') throw new Error('Git output cannot be represented losslessly');
      continue;
    }
    entries.push(decoded);
  }
  return entries;
}

/** One `ls-files -t [-v] --stage` index record. Under `-v` a lowercase tag marks an
 *  assume-unchanged entry; tag `S` is skip-worktree. */
export interface IndexRecord { file: string; mode: string; oid: string; stage: string; assumeUnchanged: boolean; skipWorktree: boolean }

/** Parses an index record, the one reading shared by the fingerprint, preservation and
 *  repository state, so all of them refuse the same unprovable shapes (#352). */
export function parseIndexRecord(record: string): IndexRecord {
  const match = /^([A-Za-z]) (\d{6}) ([0-9a-f]+) (\d)\t([\s\S]+)$/.exec(record);
  if (!match) throw new Error('Unsupported Git index record');
  const tag = match[1]!;
  return { file: match[5]!, mode: match[2]!, oid: match[3]!, stage: match[4]!,
    assumeUnchanged: tag !== tag.toUpperCase(), skipWorktree: tag.toUpperCase() === 'S' };
}

/** Why an index record's work-tree bytes are hidden from status and diff, or null. */
export function hiddenIndexShape(record: IndexRecord): 'assume-unchanged' | 'skip-worktree' | 'unmerged' | null {
  if (record.assumeUnchanged) return 'assume-unchanged';
  if (record.skipWorktree) return 'skip-worktree';
  return record.stage === '0' ? null : 'unmerged';
}

/** A git read whose exit status 1 means "absent" rather than "unreadable"; the output is trimmed. */
export function gitReadOptional(cwd: string, sub: GitReadSubcommand, args: readonly string[] = []): string | null {
  try {
    return gitRead(cwd, sub, args).trim();
  } catch (error) {
    if ((error as { status?: number }).status === 1) return null;
    throw error;
  }
}

/** The real temporary directory every snapshot lies directly under. */
export function snapshotRoot(): string {
  return realpathSync(os.tmpdir());
}

/** The only options each snapshot-building subcommand may carry: none of them names a path. */
const SNAPSHOT_OPTIONS: Record<GitSnapshotSubcommand, ReadonlySet<string>> = {
  clone: new Set(['-q', '--shared', '--no-checkout']),
  config: new Set(),
  remote: new Set(['--push']),
  checkout: new Set(['-q', '--detach']),
};

/**
 * Run one snapshot-building git command. The snapshot must be an absolute path that
 * lies directly under the real temporary directory and carries the snapshot prefix.
 * `clone` runs from that root and must name the snapshot as its destination; every
 * other subcommand runs in the snapshot. Only a closed set of options is admitted per
 * subcommand — `config --file`, `clone --separate-git-dir` and the like would write
 * outside the snapshot. All run with hooks disabled, the repository-selecting
 * variables removed and `GIT_DIR` set to the snapshot's own `.git`, so an inherited
 * `GIT_DIR` cannot point `config`, `remote` or `checkout` at the main repository.
 */
export function gitSnapshot(dir: string, sub: GitSnapshotSubcommand, args: readonly string[]): void {
  if (!(GIT_SNAPSHOT_SUBCOMMANDS as readonly string[]).includes(sub)) {
    throw new Error(`git ${sub} is not a snapshot-building subcommand`);
  }
  const option = args.find((arg) => arg.startsWith('-') && !SNAPSHOT_OPTIONS[sub].has(arg));
  if (option !== undefined) {
    throw new Error(`git ${sub} ${option} is not an option the snapshot builder may pass`);
  }
  if (!path.isAbsolute(dir)) {
    throw new Error(`Refusing a snapshot git command on a relative path: ${dir}`);
  }
  const root = snapshotRoot();
  const resolved = path.resolve(dir);
  let real: string;
  try {
    real = realpathSync(resolved);
  } catch {
    throw new Error(`Refusing a snapshot git command outside the temporary directory: ${dir}`);
  }
  // Judged on the real path: a symlink under the temporary directory carrying the
  // snapshot prefix would otherwise point every command at its target.
  if (path.dirname(real) !== root || !path.basename(real).startsWith(SNAPSHOT_PREFIX)) {
    throw new Error(`Refusing a snapshot git command outside the temporary directory: ${dir}`);
  }
  if (sub === 'clone' && args[args.length - 1] !== dir) {
    throw new Error('A snapshot clone must name the snapshot as its destination');
  }
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', sub, ...args], {
    cwd: sub === 'clone' ? root : real,
    stdio: 'pipe',
    env: fixedGitEnv({ GIT_DIR: path.join(real, '.git') }),
  });
}

const CHECKOUT_CONVERSION_ATTRIBUTES = new Set(['crlf', 'ident', 'filter', 'eol', 'text', 'working-tree-encoding']);

export function conversionPaths(output: Buffer, paths: ReadonlySet<string>): string[] {
  if (output.length === 0) return [];
  const fields = output.toString('utf8').split('\0');
  if (fields.pop() !== '' || fields.length % 3 !== 0) throw new Error('incomplete Git attribute record');
  const filtered: string[] = [];
  for (let i = 0; i < fields.length; i += 3) {
    const file = fields[i]!;
    const attribute = fields[i + 1]!;
    if (!paths.has(file) || !attribute) throw new Error('invalid Git attribute record');
    if (CHECKOUT_CONVERSION_ATTRIBUTES.has(attribute)) filtered.push(file);
  }
  return filtered;
}
