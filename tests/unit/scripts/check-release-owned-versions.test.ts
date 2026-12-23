import { describe, it, expect } from 'vitest';
import {
  extractVersions,
  evaluateVersionGate,
  renderOutcome,
  runVersionGate,
  type Extracted,
  type GateIo,
} from '../../../scripts/check-release-owned-versions.js';

const PACKAGE = (version: unknown): string => JSON.stringify({ name: 'prospec', version });
const VERSION_SOURCE = (floor: string): string =>
  [
    "export const PROSPEC_VERSION: string = process.env.PROSPEC_VERSION || pkgVersion;",
    '',
    '/** The probe floor. */',
    `export const MINIMUM_CLI_VERSION = '${floor}';`,
    '',
  ].join('\n');

describe('extractVersions (REQ-TESTS-178)', () => {
  it('reads the package version and the CLI floor from the two file texts', () => {
    expect(extractVersions(PACKAGE('2.14.1'), VERSION_SOURCE('2.13.0'))).toEqual({
      ok: true,
      versions: { packageVersion: '2.14.1', floor: '2.13.0' },
    });
  });

  it('reports package.json when its text is not JSON', () => {
    expect(extractVersions('{ not json', VERSION_SOURCE('2.14.1'))).toEqual({
      ok: false,
      file: 'package.json',
    });
  });

  it.each([
    ['is missing', JSON.stringify({ name: 'prospec' })],
    ['is not a string', PACKAGE(2)],
    ['is empty', PACKAGE('')],
    ['belongs to a non-object document', 'null'],
  ])('reports package.json when the version field %s', (_label, text) => {
    expect(extractVersions(text, VERSION_SOURCE('2.14.1'))).toEqual({ ok: false, file: 'package.json' });
  });

  it('reports src/types/version.ts when the floor declaration is absent', () => {
    expect(extractVersions(PACKAGE('2.14.1'), 'export const PROSPEC_VERSION = "x";\n')).toEqual({
      ok: false,
      file: 'src/types/version.ts',
    });
  });

  it('does not take the floor from a comment that mentions the constant', () => {
    const commentOnly = "// export const MINIMUM_CLI_VERSION = '9.9.9';\n";
    expect(extractVersions(PACKAGE('2.14.1'), commentOnly)).toEqual({
      ok: false,
      file: 'src/types/version.ts',
    });
  });
});

const read = (packageVersion: string, floor: string): Extracted => ({
  ok: true,
  versions: { packageVersion, floor },
});

describe('evaluateVersionGate (REQ-TESTS-178)', () => {
  it('is unchanged when both values equal their merge-base values', () => {
    expect(evaluateVersionGate(read('2.14.1', '2.14.1'), read('2.14.1', '2.14.1'))).toEqual({
      kind: 'unchanged',
    });
  });

  it('names the package version when only it changed', () => {
    expect(evaluateVersionGate(read('2.14.1', '2.14.1'), read('2.14.2', '2.14.1'))).toEqual({
      kind: 'changed',
      changes: [{ label: 'package.json version', base: '2.14.1', head: '2.14.2' }],
    });
  });

  it('names the CLI floor when only it changed', () => {
    expect(evaluateVersionGate(read('2.14.1', '2.13.0'), read('2.14.1', '2.14.1'))).toEqual({
      kind: 'changed',
      changes: [{ label: 'MINIMUM_CLI_VERSION (src/types/version.ts)', base: '2.13.0', head: '2.14.1' }],
    });
  });

  it('names both values, package version first, when both changed', () => {
    const outcome = evaluateVersionGate(read('2.14.1', '2.14.1'), read('2.14.2', '2.14.2'));
    expect(outcome).toEqual({
      kind: 'changed',
      changes: [
        { label: 'package.json version', base: '2.14.1', head: '2.14.2' },
        { label: 'MINIMUM_CLI_VERSION (src/types/version.ts)', base: '2.14.1', head: '2.14.2' },
      ],
    });
  });

  it('counts a lowered value as a change', () => {
    const outcome = evaluateVersionGate(read('2.14.1', '2.14.1'), read('2.14.1', '2.13.0'));
    expect(outcome.kind).toBe('changed');
  });

  it('is unreadable at the merge-base when a base value could not be read', () => {
    expect(evaluateVersionGate({ ok: false, file: 'package.json' }, read('2.14.1', '2.14.1'))).toEqual({
      kind: 'unreadable',
      file: 'package.json',
      side: 'merge-base',
    });
  });

  it('is unreadable in the working tree when a working-tree value could not be read', () => {
    expect(
      evaluateVersionGate(read('2.14.1', '2.14.1'), { ok: false, file: 'src/types/version.ts' }),
    ).toEqual({ kind: 'unreadable', file: 'src/types/version.ts', side: 'working-tree' });
  });

  it('is base-unresolved when no base commit resolved, whatever the working tree holds', () => {
    expect(evaluateVersionGate(null, read('2.14.1', '2.14.1'))).toEqual({ kind: 'base-unresolved' });
    expect(evaluateVersionGate(null, { ok: false, file: 'package.json' })).toEqual({
      kind: 'base-unresolved',
    });
  });
});

describe('renderOutcome (REQ-TESTS-178)', () => {
  const BASE = 'abcdef0123456789abcdef0123456789abcdef01';

  it('unchanged renders one stdout line naming the base, exit 0', () => {
    const r = renderOutcome({ kind: 'unchanged' }, BASE);
    expect(r.stream).toBe('stdout');
    expect(r.exitCode).toBe(0);
    expect(r.message).toBe('✓ versions:check — package version and CLI floor unchanged since abcdef012345');
  });

  it('changed renders on stderr, exit 1, with each value, both sides, the base and the rule', () => {
    const r = renderOutcome(
      {
        kind: 'changed',
        changes: [
          { label: 'package.json version', base: '2.14.1', head: '2.14.2' },
          { label: 'MINIMUM_CLI_VERSION (src/types/version.ts)', base: '2.13.0', head: '2.14.2' },
        ],
      },
      BASE,
    );
    expect(r.stream).toBe('stderr');
    expect(r.exitCode).toBe(1);
    const lines = r.message.split('\n');
    expect(lines[0]).toBe('✗ versions:check — 2 release-owned value(s) changed since abcdef012345:');
    expect(lines[1]).toBe('    package.json version: 2.14.1 → 2.14.2');
    expect(lines[2]).toBe('    MINIMUM_CLI_VERSION (src/types/version.ts): 2.13.0 → 2.14.2');
    expect(lines[3]).toContain('change only in the release commit');
    expect(lines[4]).toContain('origin/main');
    expect(lines).toHaveLength(5);
  });

  it('changed lists exactly the values it was given', () => {
    const r = renderOutcome(
      { kind: 'changed', changes: [{ label: 'package.json version', base: '2.14.1', head: '2.14.2' }] },
      BASE,
    );
    expect(r.message).toContain('1 release-owned value(s) changed');
    expect(r.message).not.toContain('MINIMUM_CLI_VERSION');
  });

  it('base-unresolved renders on stderr, exit 1, naming fetch-depth: 0', () => {
    const r = renderOutcome({ kind: 'base-unresolved' }, null);
    expect(r.stream).toBe('stderr');
    expect(r.exitCode).toBe(1);
    expect(r.message).toContain('could not resolve a base commit');
    expect(r.message).toContain('`fetch-depth: 0`');
  });

  it('unreadable at the merge-base renders on stderr, exit 1, naming the file and the base', () => {
    const r = renderOutcome({ kind: 'unreadable', file: 'package.json', side: 'merge-base' }, BASE);
    expect(r.stream).toBe('stderr');
    expect(r.exitCode).toBe(1);
    expect(r.message).toContain('package.json');
    expect(r.message).toContain('at the merge-base abcdef012345');
  });

  it('unreadable in the working tree renders on stderr, exit 1, naming the file', () => {
    const r = renderOutcome(
      { kind: 'unreadable', file: 'src/types/version.ts', side: 'working-tree' },
      BASE,
    );
    expect(r.exitCode).toBe(1);
    expect(r.message).toContain('src/types/version.ts');
    expect(r.message).toContain('in the working tree');
    expect(r.message).not.toContain('merge-base');
  });
});

describe('runVersionGate (REQ-TESTS-178)', () => {
  const BASE = 'abcdef0123456789abcdef0123456789abcdef01';
  const files = (packageVersion: string, floor: string): Record<string, string> => ({
    'package.json': PACKAGE(packageVersion),
    'src/types/version.ts': VERSION_SOURCE(floor),
  });
  const reader = (contents: Record<string, string>) => (file: string): string => {
    const text = contents[file];
    if (text === undefined) throw new Error(`unreadable: ${file}`);
    return text;
  };
  const io = (overrides: Partial<GateIo> = {}): GateIo => ({
    resolveBase: () => BASE,
    readAtBase: (_base, file) => reader(files('2.14.1', '2.14.1'))(file),
    readWorkingTree: reader(files('2.14.1', '2.14.1')),
    ...overrides,
  });

  it('passes when both sides hold the same values', () => {
    const r = runVersionGate(io());
    expect(r.exitCode).toBe(0);
    expect(r.message).toContain('unchanged since abcdef012345');
  });

  it('reads the base side at the resolved base commit', () => {
    const seen: string[] = [];
    runVersionGate(
      io({
        readAtBase: (base, file) => {
          seen.push(`${base}:${file}`);
          return reader(files('2.14.1', '2.14.1'))(file);
        },
      }),
    );
    expect(seen).toEqual([`${BASE}:package.json`, `${BASE}:src/types/version.ts`]);
  });

  it('fails and names both sides when the working tree moved the package version', () => {
    const r = runVersionGate(io({ readWorkingTree: reader(files('2.14.2', '2.14.1')) }));
    expect(r.exitCode).toBe(1);
    expect(r.message).toContain('package.json version: 2.14.1 → 2.14.2');
  });

  it('fails as base-unresolved, reading no base file, when no base commit resolves', () => {
    let baseReads = 0;
    const r = runVersionGate(
      io({
        resolveBase: () => null,
        readAtBase: () => {
          baseReads += 1;
          return '';
        },
      }),
    );
    expect(r.exitCode).toBe(1);
    expect(r.message).toContain('`fetch-depth: 0`');
    expect(baseReads).toBe(0);
  });

  it('fails naming the file when a base file cannot be read', () => {
    const r = runVersionGate(
      io({
        readAtBase: (_base, file) =>
          reader({ 'package.json': PACKAGE('2.14.1') })(file),
      }),
    );
    expect(r.exitCode).toBe(1);
    expect(r.message).toContain('src/types/version.ts at the merge-base abcdef012345');
  });

  it('fails naming the file when a working-tree file cannot be read', () => {
    const r = runVersionGate(
      io({ readWorkingTree: reader({ 'src/types/version.ts': VERSION_SOURCE('2.14.1') }) }),
    );
    expect(r.exitCode).toBe(1);
    expect(r.message).toContain('package.json in the working tree');
  });
});
