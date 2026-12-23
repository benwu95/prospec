/**
 * `pnpm versions:check` — fail when a change moves a release-owned version.
 *
 * The package version (`package.json`) and the skills' CLI floor
 * (`MINIMUM_CLI_VERSION`) change in the release commit, which is pushed to `main`
 * directly. This gate compares both values between the merge-base with `origin/main`
 * and the working tree, so a pull request that edits either one goes red, while the
 * push of the release commit — where HEAD is the merge-base — stays green. It
 * therefore fails by design in a local tree that is preparing a release.
 * Repo-internal — `scripts/` is not shipped.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, resolveBase, type GateRender } from './check-knowledge-sync.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PACKAGE_FILE = 'package.json';
export const FLOOR_FILE = 'src/types/version.ts';

const FLOOR_DECLARATION = /^export const MINIMUM_CLI_VERSION = '([^']+)';/m;

export interface ReleaseOwnedVersions {
  packageVersion: string;
  floor: string;
}

export type Extracted =
  | { ok: true; versions: ReleaseOwnedVersions }
  | { ok: false; file: string };

/**
 * Both values from the two files' TEXT — the base side exists only as `git show`
 * output, so neither side can be imported, and one parser serves both.
 */
export function extractVersions(packageText: string, floorSourceText: string): Extracted {
  let packageVersion: unknown;
  try {
    packageVersion = (JSON.parse(packageText) as { version?: unknown } | null)?.version;
  } catch {
    return { ok: false, file: PACKAGE_FILE };
  }
  if (typeof packageVersion !== 'string' || packageVersion.length === 0) {
    return { ok: false, file: PACKAGE_FILE };
  }
  const floor = FLOOR_DECLARATION.exec(floorSourceText)?.[1];
  if (floor === undefined) return { ok: false, file: FLOOR_FILE };
  return { ok: true, versions: { packageVersion, floor } };
}

export interface VersionChange {
  label: string;
  base: string;
  head: string;
}

export type GateOutcome =
  | { kind: 'unchanged' }
  | { kind: 'changed'; changes: VersionChange[] }
  | { kind: 'unreadable'; file: string; side: 'merge-base' | 'working-tree' }
  | { kind: 'base-unresolved' };

/**
 * Pure core (git-free). `base` is `null` when no base commit resolved — reported
 * before either side's readability, because without a base there is no range to
 * judge. An unreadable side fails closed: a value that cannot be compared is never
 * a pass. Any difference counts, a lowered value included.
 */
export function evaluateVersionGate(base: Extracted | null, head: Extracted): GateOutcome {
  if (base === null) return { kind: 'base-unresolved' };
  if (!base.ok) return { kind: 'unreadable', file: base.file, side: 'merge-base' };
  if (!head.ok) return { kind: 'unreadable', file: head.file, side: 'working-tree' };
  const changes: VersionChange[] = [];
  if (base.versions.packageVersion !== head.versions.packageVersion) {
    changes.push({
      label: `${PACKAGE_FILE} version`,
      base: base.versions.packageVersion,
      head: head.versions.packageVersion,
    });
  }
  if (base.versions.floor !== head.versions.floor) {
    changes.push({
      label: `MINIMUM_CLI_VERSION (${FLOOR_FILE})`,
      base: base.versions.floor,
      head: head.versions.floor,
    });
  }
  return changes.length > 0 ? { kind: 'changed', changes } : { kind: 'unchanged' };
}

/**
 * Render an outcome to its message, stream and exit code — pure, so the wording a
 * contributor acts on is unit-tested. `base` is `null` only for `base-unresolved`.
 */
export function renderOutcome(outcome: GateOutcome, base: string | null): GateRender {
  const short = base === null ? '' : base.slice(0, 12);
  if (outcome.kind === 'unchanged') {
    return {
      stream: 'stdout',
      message: `✓ versions:check — package version and CLI floor unchanged since ${short}`,
      exitCode: 0,
    };
  }
  if (outcome.kind === 'base-unresolved') {
    return {
      stream: 'stderr',
      message: [
        '✗ versions:check could not resolve a base commit (origin/main / main).',
        '  In CI, check out with `fetch-depth: 0` so the base branch history is present.',
      ].join('\n'),
      exitCode: 1,
    };
  }
  if (outcome.kind === 'unreadable') {
    const where = outcome.side === 'merge-base' ? `at the merge-base ${short}` : 'in the working tree';
    return {
      stream: 'stderr',
      message: `✗ versions:check could not read a release-owned version from ${outcome.file} ${where}.`,
      exitCode: 1,
    };
  }
  return {
    stream: 'stderr',
    message: [
      `✗ versions:check — ${outcome.changes.length} release-owned value(s) changed since ${short}:`,
      ...outcome.changes.map((c) => `    ${c.label}: ${c.base} → ${c.head}`),
      '  The package version and the CLI floor change only in the release commit — restore both to their base values.',
      '  If this change did not touch them, the local base is stale: update origin/main and re-run.',
    ].join('\n'),
    exitCode: 1,
  };
}

/** The three reads the gate needs — injected so every failure mapping is unit-tested. */
export interface GateIo {
  /** The base commit, or `null` when no base ref resolves. */
  resolveBase(): string | null;
  /** A file's text at the base commit; throws when it cannot be read. */
  readAtBase(base: string, file: string): string;
  /** A file's text in the working tree; throws when it cannot be read. */
  readWorkingTree(file: string): string;
}

function readSide(read: (file: string) => string): Extracted {
  const texts: string[] = [];
  for (const file of [PACKAGE_FILE, FLOOR_FILE]) {
    try {
      texts.push(read(file));
    } catch {
      return { ok: false, file };
    }
  }
  return extractVersions(texts[0]!, texts[1]!);
}

export function runVersionGate(io: GateIo): GateRender {
  const base = io.resolveBase();
  const outcome = evaluateVersionGate(
    base === null ? null : readSide((file) => io.readAtBase(base, file)),
    readSide((file) => io.readWorkingTree(file)),
  );
  return renderOutcome(outcome, base);
}

function main(): void {
  const { stream, message, exitCode } = runVersionGate({
    resolveBase,
    readAtBase: (base, file) => git(['show', `${base}:${file}`]),
    readWorkingTree: (file) => readFileSync(path.join(REPO_ROOT, file), 'utf-8'),
  });
  (stream === 'stderr' ? console.error : console.log)(message);
  if (exitCode !== 0) process.exit(exitCode);
}

if (process.argv[1] !== undefined && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  main();
}
