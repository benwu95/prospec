import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GitOidSchema, type MergeBasis } from '../types/change.js';
import { inEvidenceScope } from '../types/config.js';
import {
  conversionPaths, decodeGitRecords, fixedGitEnv, gitConfigEnv, GIT_READ_MAX_BUFFER, GIT_READ_TIMEOUT_MS, hiddenIndexShape, parseIndexRecord, readIndexEntries,
} from './git-read.js';

function historyEnv() {
  return fixedGitEnv({
    GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '',
    GIT_GRAFT_FILE: '/dev/null', GIT_OPTIONAL_LOCKS: '0',
  });
}

function git(cwd: string, args: string[], env = historyEnv(), input?: string): Buffer {
  return execFileSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args], {
    cwd, env, input, stdio: 'pipe', timeout: GIT_READ_TIMEOUT_MS, maxBuffer: GIT_READ_MAX_BUFFER,
  });
}

export function verifyMergeHistory(cwd: string, target: string, basis: MergeBasis, current: MergeBasis): string {
  for (const id of [target, basis.head, basis.tip, basis.ancestor, current.head, current.tip]) {
    if (!GitOidSchema.safeParse(id).success || id.length !== current.head.length) throw new Error('Expected full Git commit IDs');
  }
  const query = (...args: string[]) => git(cwd, args).toString().trimEnd();
  const parents = query('rev-list', '--parents', '-n1', target, '--').split(' ');
  const [, first, second] = parents;
  if (parents.length !== 3 || !first || !second) throw new Error('Expected a merge with exactly two parents');
  for (const start of new Set([current.head, current.tip])) {
    if (!query('rev-list', '--first-parent', start, '^' + first, '--').split('\n').includes(target)) {
      throw new Error('Merge target must be on the first-parent chains of HEAD and the configured base');
    }
  }
  const fork = (a: string, b: string) => query('merge-base', '--all', a, b);
  if (fork(basis.tip, first) !== basis.tip || fork(basis.head, second) !== basis.head) {
    throw new Error('Merge lineage does not match the recorded base tip and HEAD');
  }
  if (fork(basis.head, basis.tip) !== basis.ancestor || fork(first, second) !== basis.ancestor) {
    throw new Error('Expected the same unique fork point as recorded');
  }
  const paths = new Set(basis.paths);
  if (!paths.size || paths.size !== basis.paths.length) throw new Error('Expected non-empty, unique merge paths');
  function checkPaths(from: string, to: string, side: string) {
    const actual = decodeGitRecords(git(cwd, ['diff', '--relative', '--name-only', '-z', '--no-renames',
      '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', from, to, '--', '.'])).filter(inEvidenceScope);
    if (actual.length !== paths.size || actual.some(file => !paths.has(file))) {
      throw new Error(`Merge ${side} paths differ from the recorded diff`);
    }
  }
  checkPaths(basis.ancestor, second, 'feature');
  checkPaths(first, target, 'landed');
  return second;
}

type TreeEntry = { mode: string; oid: string };
export interface HistoricalTree {
  entries: ReadonlyMap<string, TreeEntry>;
  read(file: string): Buffer | undefined;
  glob(pathspecs: string[]): string[];
  prefetch?(files: readonly string[]): void;
}

// check-attr may silently treat a missing attributes blob as an empty file.
function checkAttributes(cwd: string, top: string, env: NodeJS.ProcessEnv) {
  const prefix = git(cwd, ['rev-parse', '--show-prefix'], env).toString().slice(0, -1);
  const records = readIndexEntries(top, {
    decoding: 'strict', noOptionalLocks: true, env, pathspecs: [':(glob)**/.gitattributes'],
  });
  const ids = new Set<string>();
  for (const raw of records) {
    const { file, mode, oid } = parseIndexRecord(raw);
    const directory = file.slice(0, -'.gitattributes'.length);
    if (!directory.startsWith(prefix) && !prefix.startsWith(directory)) continue;
    if (mode !== '100644' && mode !== '100755') throw new Error(`Unsupported attributes file: ${file}`);
    ids.add(oid);
  }
  try { readBlobs(cwd, env, ids, new Map()); }
  catch { throw new Error('Unreadable historical attributes blob'); }
}

function readBlobs(cwd: string, env: NodeJS.ProcessEnv, ids: Set<string>, blobs: Map<string, Buffer>) {
  if (!ids.size) return;
  const raw = git(cwd, ['cat-file', '--batch'], env, [...ids].join('\n') + '\n');
  let offset = 0;
  for (const oid of ids) {
    const end = raw.indexOf(10, offset);
    const header = raw.toString('utf8', offset, end).split(' ');
    const length = Number(header[2]);
    if (end < 0 || header[0] !== oid || header[1] !== 'blob' || !Number.isSafeInteger(length) || length < 0
      || raw[end + 1 + length] !== 10) throw new Error(`Cannot read historical blob ${oid}`);
    blobs.set(oid, raw.subarray(end + 1, end + 1 + length));
    offset = end + 2 + length;
  }
  if (offset !== raw.length) throw new Error('Unexpected historical blob output');
}

function blobReader(cwd: string, env: NodeJS.ProcessEnv, entries: Map<string, TreeEntry>) {
  // Keep the historical index but consult the checkout's info/attributes and global settings.
  const checkout = { ...historyEnv(), GIT_INDEX_FILE: path.join(env.GIT_DIR!, 'index') };
  const autocrlf = git(cwd, ['config', '--get', '--default=false', 'core.autocrlf'], gitConfigEnv(checkout)).toString().trim();
  if (!/^(false|no|off|0|input)$/i.test(autocrlf)) throw new Error('Unproved checkout conversion via core.autocrlf');
  const folded = (file: string) => file.normalize('NFD').toUpperCase();
  const spellings = new Map<string, string | null>();
  for (const file of entries.keys()) {
    const key = folded(file);
    spellings.set(key, spellings.has(key) ? null : file);
  }
  const blobs = new Map<string, Buffer>();
  const checked = new Set<string>();
  function prefetch(files: readonly string[]) {
    const paths = files.filter(file => entries.has(file) && !checked.has(file));
    if (!paths.length) return;
    const ids = new Set<string>();
    for (const file of paths) {
      const { mode, oid } = entries.get(file)!;
      if (mode !== '100644' && mode !== '100755') throw new Error(`Unsupported historical mode ${mode} for ${file}`);
      if (!blobs.has(oid)) ids.add(oid);
    }
    for (const source of [env, checkout]) {
      const attrs = git(cwd, ['check-attr', '--cached', '--stdin', '-z', '--all'], source, paths.join('\0') + '\0');
      const [converted] = conversionPaths(attrs, new Set(paths));
      if (converted) throw new Error(`Unproved historical checkout conversion for ${converted}`);
    }
    readBlobs(cwd, env, ids, blobs);
    for (const file of paths) checked.add(file);
  }
  return {
    prefetch,
    read(file: string) {
      const spelling = spellings.get(folded(file));
      if (spelling !== undefined && spelling !== file) throw new Error(`Ambiguous historical spelling: ${file}`);
      const entry = entries.get(file);
      if (!entry) return undefined;
      prefetch([file]);
      return blobs.get(entry.oid);
    },
  };
}

export function withHistoricalTree<T>(cwd: string, oid: string, read: (tree: HistoricalTree) => T): T {
  if (!GitOidSchema.safeParse(oid).success) throw new Error('Expected a full Git commit ID');
  const info = git(cwd, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-path', 'objects', '--show-object-format']);
  const [top, objects, format] = info.toString().split('\n');
  if (!top || !objects || !info.equals(Buffer.from(`${top}\n${objects}\n${format}\n`))
    || format !== (oid.length === 40 ? 'sha1' : 'sha256')) {
    throw new Error('Cannot determine historical repository paths or object format');
  }
  const temp = mkdtempSync(path.join(os.tmpdir(), 'prospec-tree-'));
  try {
    // Configured post-index-change hooks can run even when core.hooksPath points at /dev/null.
    const env = historyEnv();
    delete env.GIT_CONFIG_PARAMETERS;
    env.GIT_CONFIG_COUNT = '0';
    env.GIT_CONFIG_NOSYSTEM = '1';
    env.GIT_CONFIG_GLOBAL = '/dev/null';
    git(temp, ['init', '--bare', '--template=', '--object-format=' + format], env);
    env.GIT_DIR = temp;
    env.GIT_WORK_TREE = top;
    env.GIT_OBJECT_DIRECTORY = objects;
    git(cwd, ['read-tree', oid], env);
    checkAttributes(cwd, top, env);
    const list = (pathspecs?: string[]) => readIndexEntries(cwd, {
      decoding: 'strict', noOptionalLocks: true, env, pathspecs,
    }).map(parseIndexRecord);
    const entries = new Map<string, TreeEntry>();
    for (const entry of list()) {
      if (hiddenIndexShape(entry)) throw new Error(`Unprovable historical entry ${entry.file}`);
      if (entry.mode === '160000') throw new Error(`Unexpanded historical gitlink ${entry.file}`);
      entries.set(entry.file, { mode: entry.mode, oid: entry.oid });
    }
    return read({
      entries,
      ...blobReader(cwd, env, entries),
      glob: patterns => list(patterns).map(entry => entry.file),
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
