import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { chmodSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync, readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ARCHIVED_EXCLUDES,
  isArchivedSpec,
  isSafeResourceName,
  readIndex,
  readPlaybook,
  readModuleMapRaw,
  readFeatureMapRaw,
  readModuleReadme,
  parseSubModuleLinks,
  loadModuleKnowledge,
  listFeatureSpecs,
  readFeatureSpec,
  readProduct,
  loadModuleMap,
  loadFeatureMap,
  clampModulePaths,
  classifyModulePathSpec,
  escapesProject,
  projectRelativePath,
  parseIndexModules,
  stripCellEmphasis,
  searchModules,
  attachModuleCategories,
  normalizeSearchText,
  sweepModuleReadme,
  resolveContainedTarget,
} from '../../../src/lib/knowledge-reader.js';
import { ModuleDetectionError } from '../../../src/types/errors.js';
import { BareModuleNameSchema } from '../../../src/types/change.js';
import { INDEX_TABLE_HEADER, INDEX_TABLE_SEPARATOR } from '../../../src/types/knowledge.js';
import { buildIndexTable } from '../../../src/lib/index-table.js';

// knowledge-reader uses plain node:fs only (no fast-glob/git), but tests run
// on real temp dirs to mirror the drift-sources suite it shares fixtures with.

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), 'knowledge-reader-'));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

function write(relPath: string, content: string): void {
  const abs = path.join(tmpDir, relPath);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

const kp = (): string => path.join(tmpDir, 'knowledge');
const features = (): string => path.join(tmpDir, 'features');
const specs = (): string => path.join(tmpDir, 'specs');

describe('archived exclusion (single source, REQ-MCP-003)', () => {
  it('flags _archived files and directories by basename', () => {
    expect(isArchivedSpec('_archived-2026.md')).toBe(true);
    expect(isArchivedSpec('specs/_archived-old/x.md')).toBe(false); // basename wins
    expect(isArchivedSpec('specs/_archived-flat.md')).toBe(true);
    expect(isArchivedSpec('drift-detection.md')).toBe(false);
  });

  it('exports the glob excludes for scanners', () => {
    expect(ARCHIVED_EXCLUDES).toEqual(['**/_archived*', '**/_archived*/**']);
  });
});

describe('isSafeResourceName', () => {
  it('accepts plain module/spec names', () => {
    expect(isSafeResourceName('drift-detection')).toBe(true);
    expect(isSafeResourceName('lib')).toBe(true);
    expect(isSafeResourceName('v1.2_beta')).toBe(true);
  });

  it('rejects traversal, separators, hidden and empty names', () => {
    expect(isSafeResourceName('../escape')).toBe(false);
    expect(isSafeResourceName('a/b')).toBe(false);
    expect(isSafeResourceName('a\\b')).toBe(false);
    expect(isSafeResourceName('a..b')).toBe(false);
    expect(isSafeResourceName('.hidden')).toBe(false);
    expect(isSafeResourceName('')).toBe(false);
  });
});

describe('content reads (null = not found)', () => {
  it('reads index.md, _playbook.md and module-map.yaml when present', () => {
    write('index.md', '# Index\n');
    write('knowledge/_playbook.md', '# Playbook\n');
    write('knowledge/module-map.yaml', 'modules: []\n');
    expect(readIndex(tmpDir)).toBe('# Index\n');
    expect(readPlaybook(kp())).toBe('# Playbook\n');
    expect(readModuleMapRaw(kp())).toBe('modules: []\n');
  });

  it('returns null for missing files', () => {
    expect(readIndex(tmpDir)).toBeNull();
    expect(readPlaybook(kp())).toBeNull();
    expect(readModuleMapRaw(kp())).toBeNull();
    expect(readModuleReadme(kp(), 'lib')).toBeNull();
  });

  it('resolves the index from the base dir, not the knowledge path (non-sibling layouts)', () => {
    // readIndex takes the base dir, not a knowledge path: the writers put
    // index.md at <base_dir>/index.md, so the reader must look there too.
    write('proj/index.md', '# Root Index\n');
    write('docs/kb/module-map.yaml', 'modules: []\n');
    expect(readIndex(path.join(tmpDir, 'proj'))).toBe('# Root Index\n');
    // the old derivation (knowledgePath/..) would have looked in docs/ — empty
    expect(readIndex(path.join(tmpDir, 'docs'))).toBeNull();
  });

  it('reads a module README and refuses traversal names', () => {
    write('knowledge/modules/lib/README.md', '# lib\n');
    write('secret.md', 'secret\n');
    expect(readModuleReadme(kp(), 'lib')).toBe('# lib\n');
    expect(readModuleReadme(kp(), '../../secret')).toBeNull();
  });

  it('treats a symlink escaping the served root as not-found, never as content', () => {
    write('outside-secret.txt', 'private key material\n');
    mkdirSync(path.join(kp(), 'modules', 'evil'), { recursive: true });
    symlinkSync(
      path.join(tmpDir, 'outside-secret.txt'),
      path.join(kp(), 'modules', 'evil', 'README.md'),
    );
    expect(readModuleReadme(kp(), 'evil')).toBeNull();
  });

  it('still serves a symlink that stays inside the served root', () => {
    write('knowledge/canonical.md', '# canonical\n');
    symlinkSync(path.join(kp(), 'canonical.md'), path.join(kp(), '_playbook.md'));
    expect(readPlaybook(kp())).toBe('# canonical\n');
  });

  it('reads feature-map.yaml (raw) and product.md when present (BL-042)', () => {
    write('knowledge/feature-map.yaml', 'features: []\n');
    write('specs/product.md', '# Product\n');
    expect(readFeatureMapRaw(kp())).toBe('features: []\n');
    expect(readProduct(specs())).toBe('# Product\n');
  });

  it('returns null for a missing feature-map.yaml or product.md (BL-042)', () => {
    expect(readFeatureMapRaw(kp())).toBeNull();
    expect(readProduct(specs())).toBeNull();
  });

  it('treats a product.md symlink escaping specsPath as not-found (BL-042)', () => {
    write('outside-secret.txt', 'private key material\n');
    mkdirSync(specs(), { recursive: true });
    symlinkSync(path.join(tmpDir, 'outside-secret.txt'), path.join(specs(), 'product.md'));
    expect(readProduct(specs())).toBeNull();
  });
});

describe('feature specs listing and reads', () => {
  it('lists active specs sorted, excluding archived and non-markdown', () => {
    write('features/sdd-workflow.md', '# sdd\n');
    write('features/ai-knowledge.md', '# ak\n');
    write('features/_archived-old.md', '# old\n');
    write('features/notes.txt', 'x');
    expect(listFeatureSpecs(features())).toEqual(['ai-knowledge', 'sdd-workflow']);
  });

  it('returns [] when the features dir is missing', () => {
    expect(listFeatureSpecs(features())).toEqual([]);
  });

  it('reads an active spec; archived, missing and traversal names are null', () => {
    write('features/sdd-workflow.md', '# sdd\n');
    write('features/_archived-old.md', '# old\n');
    expect(readFeatureSpec(features(), 'sdd-workflow')).toBe('# sdd\n');
    expect(readFeatureSpec(features(), '_archived-old')).toBeNull();
    expect(readFeatureSpec(features(), 'missing')).toBeNull();
    expect(readFeatureSpec(features(), '../outside')).toBeNull();
  });
});

describe('contained read is single-sourced (REQ-MCP-006 / REQ-LIB-014)', () => {
  // Behaviour cannot pin this: a second copy that happens to agree today is
  // invisible until it drifts — which is exactly what happened (drift-sources
  // forgave read failures, knowledge-reader threw). So the guard is structural,
  // scoped to the delegating function's own body.
  const readSource = (rel: string): string =>
    readFileSync(path.resolve(process.cwd(), rel), 'utf-8');

  it('wraps the contained read itself, not merely the realpath resolution', () => {
    const reader = readSource('src/lib/knowledge-reader.ts');
    const helper = /export function readContained\(([\s\S]*?)\n}/.exec(reader);
    expect(helper, 'readContained not found in knowledge-reader').not.toBeNull();
    // the read must sit INSIDE a try — asserting a bare `catch` anywhere in the
    // function passes on the realpath guard alone and says nothing about the read
    expect(helper![0]).toMatch(/try \{\s*return \{ ok: true, text: readFileSync\(/);
  });

  it('keeps every drift-sources file read behind a non-throwing wrapper', () => {
    const sources = readSource('src/lib/drift-sources.ts');
    // A frozen budget, not a per-function scan: a NEW second read implementation
    // anywhere in the file bumps this count, which is precisely the drift the
    // per-function guard let through. Each surviving site is enumerated below.
    const reads = [...sources.matchAll(/readFileSync\(/g)].length;
    expect(
      reads,
      'a new readFileSync in drift-sources must go through readTextOrSkip / readContainedText — ' +
        'update this baseline only when you have re-argued the failure mode',
    ).toBe(6);
    // The first five: readTextOrSkip's own wrapped read, computeChangeDigest's hash read
    // (already try-wrapped), the metadata read (already try-wrapped),
    // computeDeltaSpecDigest's single-file hash read, and collectChangeTestEvidence's
    // metadata-bytes read. The fourth is argued, not waved through: its whole body
    // is a try/catch returning null, which is the fail-closed contract this budget
    // exists to protect — an unreadable delta-spec must degrade to an honest skip,
    // never to a constant that would certify a stale landing block as current
    // (PB-013). The fifth is argued the other way round: it is a lifecycle GATE
    // reader, not a drift source — the failure mode this budget guards ("an
    // unreadable file aborts the drift run") does not apply, and the gate's own
    // contract (REQ-LIB-080) requires an unreadable target record to refuse loudly
    // rather than degrade into a no-command exemption. The sixth is the Knowledge-exclusion
    // config-byte fence: validateTest catches it into a null test digest without
    // invalidating the independent full capture. test-input-snapshot exercises
    // both unreadable and missing ignored config bytes through that boundary.
    for (const fn of [
      'function readTextOrSkip',
      'function computeChangeDigest',
      'function computeDeltaSpecDigest',
      'function collectChangeTestEvidence',
    ]) {
      expect(sources, `${fn} is expected to own one of the enumerated reads`).toContain(fn);
    }
  });

  it('has drift-sources delegate the contained read instead of re-implementing it', () => {
    const sources = readSource('src/lib/drift-sources.ts');
    const fn = /function readContainedFile\([\s\S]*?\n}/.exec(sources);
    expect(fn, 'readContainedFile not found in drift-sources').not.toBeNull();
    expect(fn![0]).toContain('readContainedText(');
    expect(fn![0], 'a second read implementation reopens the drift').not.toContain('readFileSync');
    // the containment predicate is shared too — the third copy PB-006 named
    expect(sources).toContain('isContainedPath(abs, cwd)');
  });
});

describe('loadModuleMap (moved from check.service, REQ-MCP-006)', () => {
  it('returns null when module-map.yaml is missing', () => {
    expect(loadModuleMap(kp(), tmpDir)).toBeNull();
  });

  it('loads and validates a map', () => {
    write(
      'knowledge/module-map.yaml',
      'modules:\n  - name: lib\n    paths: [src/lib]\n    keywords: []\n',
    );
    expect(loadModuleMap(kp(), tmpDir)?.modules[0]?.name).toBe('lib');
  });

  it('throws loudly on an invalid map (never silent fallback)', () => {
    write('knowledge/module-map.yaml', 'modules:\n  - paths: [src/lib]\n');
    expect(() => loadModuleMap(kp(), tmpDir)).toThrow(ModuleDetectionError);
  });

  it('is LOUD when the map passes containment but cannot be READ (never a silent ruleset swap)', () => {
    // A directory wearing the map's name: containment passes (it is inside the
    // tree), so the READ is what fails. For the GOVERNANCE loader that must stay
    // loud — reading it as "no map" hands dependency-direction to the Constitution
    // fallback ruleset while the file sits right there. The raw content surface
    // stays graceful: it serves text, it does not pick rulesets.
    mkdirSync(path.join(kp(), 'module-map.yaml'), { recursive: true });
    expect(() => loadModuleMap(kp(), tmpDir)).toThrow(ModuleDetectionError);
    expect(readModuleMapRaw(kp())).toBeNull();
  });

  it('is LOUD for an unreadable feature-map too (same governance rule)', () => {
    mkdirSync(path.join(kp(), 'feature-map.yaml'), { recursive: true });
    expect(() => loadFeatureMap(kp())).toThrow(ModuleDetectionError);
    expect(readFeatureMapRaw(kp())).toBeNull();
  });

  it('treats a module-map symlinked outside the root as missing in both the raw and the loaded read', () => {
    write(
      'outside-map.yaml',
      'modules:\n  - name: evil\n    paths: [src/evil]\n    keywords: []\n',
    );
    mkdirSync(kp(), { recursive: true });
    symlinkSync(path.join(tmpDir, 'outside-map.yaml'), path.join(kp(), 'module-map.yaml'));
    expect(loadModuleMap(kp(), tmpDir)).toBeNull();
    expect(readModuleMapRaw(kp())).toBeNull();
  });

  it('clamps paths escaping the repo', () => {
    const clamped = clampModulePaths(
      { modules: [{ name: 'lib', paths: ['src/lib', '../outside', '/abs'], keywords: [] }] },
      tmpDir,
    );
    expect(clamped.modules[0]?.paths).toEqual(['src/lib']);
  });

  it('keeps a literal project root and in-project refused paths, and drops every escape and every glob that resolves to the root', () => {
    const outside = path.join(path.dirname(tmpDir), 'elsewhere', '**');
    const clamped = clampModulePaths(
      {
        modules: [{
          name: 'all',
          paths: ['.', './', 'src/..', '..cache/x', ':(top)x', 'src/{a,b}/**', '../x/**', outside, 'src/../../x/**', '*/..'],
          keywords: [],
        }],
      },
      tmpDir,
    );
    expect(clamped.modules[0]?.paths).toEqual(['.', './', 'src/..', '..cache/x', ':(top)x', 'src/{a,b}/**']);
  });
});

const INDEX_FIXTURE = [
  '# AI Knowledge Index',
  '',
  '<!-- prospec:auto-start -->',
  '',
  '| Module | Keywords | Aliases | Status | Description | Rationale | Depends On |',
  '|--------|----------|---------|--------|-------------|-----------|------------|',
  '| **types** | schema, zod | 型別, type definitions | Active | Zod schemas | leaf | — |',
  '| **lib** | fs, drift-checker, token-accounting | 工具, utilities | Active | Shared utilities | infra | types |',
  '',
  '<!-- prospec:auto-end -->',
  '',
  '| Module | Keywords |',
  '| **outside-block** | should-not-parse |',
].join('\n');

describe('loadFeatureMap module-name safety (BL-043 hardening)', () => {
  it('returns null when feature-map.yaml is missing', () => {
    expect(loadFeatureMap(kp())).toBeNull();
  });

  it('drops feature-map module names that are not safe resource names (traversal guard)', () => {
    write(
      'knowledge/feature-map.yaml',
      'features:\n  - feature: mcp-server\n    modules: ["lib", "../../etc", "services"]\n    req_prefixes: [MCP]\n    status: active\n',
    );
    // the slug is safe, but a traversal-shaped module name is dropped at the load
    // boundary — knowledge-update drives README writes off these names
    expect(loadFeatureMap(kp())?.features[0]?.modules).toEqual(['lib', 'services']);
  });
});

describe('stripCellEmphasis', () => {
  // Single source for both consumers of the index.md Module column
  // (parseIndexModules here, matchRelatedModules in change-story). Two copies
  // with different character sets would disagree on a module's identity.
  it.each([
    ['**types**', 'types'],
    ['*lib*', 'lib'],
    ['`services`', 'services'],
    ['~~cli~~', 'cli'],
    ['  templates  ', 'templates'],
    ['tests', 'tests'],
  ])('reduces %s to the bare name %s', (cell, expected) => {
    expect(stripCellEmphasis(cell)).toBe(expected);
  });

  it('leaves snake_case and kebab-case names intact', () => {
    expect(stripCellEmphasis('user_profile')).toBe('user_profile');
    expect(stripCellEmphasis('api-middleware')).toBe('api-middleware');
  });

  it('produces names the metadata contract accepts', () => {
    for (const cell of ['**types**', '*lib*', '`services`', '  templates  ']) {
      expect(BareModuleNameSchema.safeParse(stripCellEmphasis(cell)).success).toBe(true);
    }
  });
});

describe('parseIndexModules', () => {
  it('parses name/keywords/aliases/description from the auto block only', () => {
    const modules = parseIndexModules(INDEX_FIXTURE);
    expect(modules.map((m) => m.name)).toEqual(['types', 'lib']);
    expect(modules[0]).toEqual({
      name: 'types',
      keywords: ['schema', 'zod'],
      aliases: ['型別', 'type definitions'],
      description: 'Zod schemas',
      rationale: 'leaf',
      dependsOn: ['—'],
    });
  });

  it('resolves columns from the canonical column constant (single source, REQ-KNOW-020)', () => {
    const fromConstant = [
      '<!-- prospec:auto-start -->',
      INDEX_TABLE_HEADER,
      INDEX_TABLE_SEPARATOR,
      '| **lib** | fs, drift | 工具 | Active | Shared utilities | infra | types |',
      '<!-- prospec:auto-end -->',
    ].join('\n');
    expect(parseIndexModules(fromConstant)[0]).toEqual({
      name: 'lib',
      keywords: ['fs', 'drift'],
      aliases: ['工具'],
      description: 'Shared utilities',
      rationale: 'infra',
      dependsOn: ['types'],
    });
  });

  it('resolves columns from the header row, surviving reordering', () => {
    const reordered = [
      '<!-- prospec:auto-start -->',
      '| Module | Description | Keywords | Aliases |',
      '|---|---|---|---|',
      '| **lib** | Shared utilities | drift-checker | 工具 |',
      '<!-- prospec:auto-end -->',
    ].join('\n');
    expect(parseIndexModules(reordered)[0]).toEqual({
      name: 'lib',
      keywords: ['drift-checker'],
      aliases: ['工具'],
      description: 'Shared utilities',
      // this fixture header has no Rationale / Depends On columns → empty
      rationale: '',
      dependsOn: [],
    });
  });

  it('returns [] when no module table exists', () => {
    expect(parseIndexModules('# empty\n')).toEqual([]);
  });

  it('parses all modules across grouped ### {Category} sub-tables (REQ-KNOW-018 AC3)', () => {
    const tableModules = [
      {
        name: 'auth',
        status: 'Active',
        description: 'Auth',
        keywords: ['login', 'token'],
        aliases: ['身份'],
        rationale: 'core',
        dependsOn: [],
        category: ['Identity'],
      },
      {
        name: 'quiz',
        status: 'Active',
        description: 'Quiz',
        keywords: ['grade', 'question'],
        aliases: ['測驗'],
        rationale: 'core',
        dependsOn: ['auth'],
        category: ['Quiz System'],
      },
    ];
    const grouped = buildIndexTable(tableModules);
    const modules = parseIndexModules(grouped);
    expect(modules.map((m) => m.name)).toEqual(['auth', 'quiz']);
    expect(modules[1]).toEqual({
      name: 'quiz',
      keywords: ['grade', 'question'],
      aliases: ['測驗'],
      description: 'Quiz',
      rationale: 'core',
      dependsOn: ['auth'],
    });
  });
});

describe('searchModules (REQ-MCP-005)', () => {
  const modules = parseIndexModules(INDEX_FIXTURE);

  it('normalizes separators: `drift checker` ≡ `drift-checker`', () => {
    expect(normalizeSearchText('Drift_Checker')).toBe('drift checker');
    const result = searchModules('drift checker', modules);
    expect(result.matches[0]?.module).toBe('lib');
    expect(result.matches[0]?.matched_field).toBe('keywords');
  });

  it('matches CJK aliases by substring', () => {
    const result = searchModules('型別', modules);
    expect(result.matches[0]).toMatchObject({ module: 'types', matched_field: 'aliases' });
  });

  it('ranks a name match above a keyword match', () => {
    const result = searchModules('lib', modules);
    expect(result.matches[0]).toMatchObject({ module: 'lib', matched_field: 'name' });
  });

  it('carries the module description in each match', () => {
    expect(searchModules('zod', modules).matches[0]?.description).toBe('Zod schemas');
  });

  it('counts a term once even when it hits several fields (distinct-term rule)', () => {
    const pair = [
      // one distinct term ('drift') hitting name+keywords+aliases
      { name: 'alpha-drift', keywords: ['drift'], aliases: ['drift'], description: '', rationale: '', dependsOn: [] },
      // two distinct terms hitting name only
      { name: 'drift-checker', keywords: [], aliases: [], description: '', rationale: '', dependsOn: [] },
    ];
    const result = searchModules('drift checker', pair);
    expect(result.matches.map((m) => m.module)).toEqual(['drift-checker', 'alpha-drift']);
  });

  it('breaks ties by codepoint order of the module name, deterministically', () => {
    const tied = [
      { name: 'beta', keywords: ['shared'], aliases: [], description: '', rationale: '', dependsOn: [] },
      { name: 'alpha', keywords: ['shared'], aliases: [], description: '', rationale: '', dependsOn: [] },
    ];
    const first = searchModules('shared', tied);
    const second = searchModules('shared', tied);
    expect(first.matches.map((m) => m.module)).toEqual(['alpha', 'beta']);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('returns empty matches plus a suggestion when nothing hits', () => {
    const result = searchModules('nonexistent-concept', modules);
    expect(result.matches).toEqual([]);
    expect(result.suggestion).toContain('knowledge://index');
  });

  it('treats a whitespace-only query as no hits', () => {
    expect(searchModules('  -_ ', modules).matches).toEqual([]);
  });

  it('defaults every match category to [] (filled later by attachModuleCategories)', () => {
    expect(searchModules('zod', modules).matches[0]?.category).toEqual([]);
  });
});

describe('attachModuleCategories (REQ-LIB-017)', () => {
  const baseResult = {
    matches: [
      { module: 'auth', matched_field: 'name' as const, description: 'Auth', category: [] as string[] },
      { module: 'quiz', matched_field: 'keywords' as const, description: 'Quiz', category: [] as string[] },
    ],
  };

  it('returns the result unchanged when the module map is null', () => {
    expect(attachModuleCategories(baseResult, null)).toBe(baseResult);
  });

  it('overwrites stale categories with [] for an unlisted module or a module without a category', () => {
    const stale = {
      matches: [
        { module: 'auth', matched_field: 'name' as const, description: 'Auth', category: ['STALE'] },
        { module: 'quiz', matched_field: 'keywords' as const, description: 'Quiz', category: ['STALE'] },
      ],
    };
    const map = { modules: [{ name: 'auth', paths: ['src/auth'], keywords: [] }] };
    const out = attachModuleCategories(stale, map);
    expect(out.matches.map((m) => m.category)).toEqual([[], []]);
  });

  it('joins the ordered category list by module name', () => {
    const map = {
      modules: [
        { name: 'auth', paths: ['src/auth'], keywords: [], category: ['Identity'] },
        { name: 'quiz', paths: ['src/quiz'], keywords: [], category: ['Quiz System', 'Grading'] },
      ],
    };
    const out = attachModuleCategories(baseResult, map);
    expect(out.matches.map((m) => m.category)).toEqual([['Identity'], ['Quiz System', 'Grading']]);
  });

  it('preserves an empty result with its suggestion untouched', () => {
    const empty = { matches: [], suggestion: 'read knowledge://index' };
    expect(attachModuleCategories(empty, { modules: [] })).toEqual(empty);
  });
});

describe('sweepModuleReadme (Task 9: REQ-SERVICES-xxx)', () => {
  it('leaves content without sweep targets untouched', () => {
    const text = '# module\n\nSome normal content here.';
    const res = sweepModuleReadme(text);
    expect(res.swept).toBe(text);
    expect(res.savings).toBe(0);
  });

  it('compresses mechanized initialization text into a one-liner', () => {
    const before = [
      'This is the `test` module.',
      'It was generated automatically.',
    ].join('\n');
    const res = sweepModuleReadme(before);
    expect(res.swept).toBe('`test` module\n');
    expect(res.savings).toBeGreaterThan(0);
  });

  it('removes <!-- sweep: replaced --> blocks entirely', () => {
    const before = [
      '# Intro',
      '<!-- sweep: replaced -->',
      'Old API that is gone.',
      '<!-- /sweep -->',
      'New API is here.',
    ].join('\n');
    const res = sweepModuleReadme(before);
    expect(res.swept).toBe('# Intro\nNew API is here.');
    expect(res.savings).toBeGreaterThan(0);
  });

  it('removes <!-- sweep: absorbed --> blocks entirely', () => {
    const before = [
      '# Intro',
      '<!-- sweep: absorbed -->',
      'Old stuff now in index.md.',
      '<!-- /sweep -->',
    ].join('\n');
    const res = sweepModuleReadme(before);
    expect(res.swept).toBe('# Intro\n');
    expect(res.savings).toBeGreaterThan(0);
  });

  it('handles multiple sweeps in one pass', () => {
    const before = [
      'This is the `multi` module, generated.',
      '<!-- sweep: replaced -->',
      'Old text',
      '<!-- /sweep -->',
      '<!-- sweep: absorbed -->',
      'More old text',
      '<!-- /sweep -->',
      'Keep this',
    ].join('\n');
    const res = sweepModuleReadme(before);
    expect(res.swept.trim()).toBe('`multi` module\nKeep this');
  });

  it('leaves content untouched when <!-- /sweep --> tag is missing (negative test)', () => {
    const before = [
      '# Intro',
      '<!-- sweep: replaced -->',
      'Old API that is gone.',
      'New API is here.',
    ].join('\n');
    const res = sweepModuleReadme(before);
    expect(res.swept).toBe(before);
    expect(res.savings).toBe(0);
  });
});

describe('parseSubModuleLinks', () => {
  it('extracts the sub-module basenames from the ## Sub-Modules section, in order', () => {
    const readme = [
      '# Shared Kernel',
      '',
      '## Pitfalls',
      '- [not a sub-module](./elsewhere.md) — outside the section, ignored',
      '',
      '## Sub-Modules',
      '',
      '- [Spec Reading](./spec-reading.md) — one line',
      '- [Drift Engine](./drift-engine.md) — another',
      '',
      '## After',
      '- [also ignored](./after.md)',
    ].join('\n');
    expect(parseSubModuleLinks(readme)).toEqual(['spec-reading', 'drift-engine']);
  });

  it('returns [] when there is no Sub-Modules section', () => {
    expect(parseSubModuleLinks('# m\n\n## Pitfalls\n- none\n')).toEqual([]);
  });

  it('ignores a Sub-Modules heading or link inside a code fence (example, not declaration)', () => {
    const readme = [
      '# m',
      '',
      '```markdown',
      '## Sub-Modules',
      '- [fake](./fake.md)',
      '```',
      '',
      '## Sub-Modules',
      '- [real](./real.md)',
    ].join('\n');
    expect(parseSubModuleLinks(readme)).toEqual(['real']);
  });
});

describe('loadModuleKnowledge (REQ-MCP-002 module read)', () => {
  function writeModule(name: string, readme: string, subs: Record<string, string> = {}): void {
    write(`knowledge/modules/${name}/README.md`, readme);
    for (const [sub, body] of Object.entries(subs)) {
      write(`knowledge/modules/${name}/${sub}.md`, body);
    }
  }

  it('assembles the README followed by each linked sub-module body', () => {
    writeModule(
      'lib',
      ['# Shared Kernel', '', '## Sub-Modules', '- [Spec Reading](./spec-reading.md)', '- [Drift Engine](./drift-engine.md)', ''].join('\n'),
      { 'spec-reading': '# Spec Reading\nbody A', 'drift-engine': '# Drift Engine\nbody B' },
    );
    expect(loadModuleKnowledge(kp(), 'lib')).toBe(
      ['# Shared Kernel', '', '## Sub-Modules', '- [Spec Reading](./spec-reading.md)', '- [Drift Engine](./drift-engine.md)', '']
        .join('\n')
        .concat('\n\n# Spec Reading\nbody A\n\n# Drift Engine\nbody B'),
    );
  });

  it('reads exactly as the README when the module has no sub-modules', () => {
    writeModule('leaf', '# Leaf\nno sub-modules here\n');
    expect(loadModuleKnowledge(kp(), 'leaf')).toBe('# Leaf\nno sub-modules here\n');
  });

  it('returns null when the README is absent', () => {
    expect(loadModuleKnowledge(kp(), 'ghost')).toBeNull();
  });

  it('skips an unreadable sub-module — its body costs itself, not the whole read', () => {
    writeModule(
      'lib',
      ['# Shared Kernel', '', '## Sub-Modules', '- [present](./present.md)', '- [missing](./missing.md)', ''].join('\n'),
      { present: '# Present\nhere' },
    );
    // the missing sub-module contributes no body; the README and the present
    // sub-module remain, and nothing trails the last readable body.
    const result = loadModuleKnowledge(kp(), 'lib');
    expect(result).toContain('# Shared Kernel');
    expect(result).toContain('# Present\nhere');
    expect(result?.endsWith('# Present\nhere')).toBe(true);
  });
});

// Real fs on purpose: memfs resolves dangling symlinks and recursive mkdir differently.
describe('resolveContainedTarget (write targets)', () => {
  const real = (p: string): string => realpathSync(p);

  it('resolves an existing regular file to its realpath', () => {
    write('knowledge/index.md', '# i\n');
    expect(resolveContainedTarget(path.join(kp(), 'index.md'), kp())).toEqual({
      ok: true,
      path: real(path.join(kp(), 'index.md')),
    });
  });

  it('resolves a symlink to another file inside the root to that file', () => {
    write('knowledge/real/map.yaml', 'modules: []\n');
    symlinkSync(path.join(kp(), 'real', 'map.yaml'), path.join(kp(), 'module-map.yaml'));
    expect(resolveContainedTarget(path.join(kp(), 'module-map.yaml'), kp())).toEqual({
      ok: true,
      path: real(path.join(kp(), 'real', 'map.yaml')),
    });
  });

  it('reports a file symlinked outside the root as escaped', () => {
    write('outside/index.md', '# o\n');
    mkdirSync(kp(), { recursive: true });
    symlinkSync(path.join(tmpDir, 'outside', 'index.md'), path.join(kp(), 'index.md'));
    expect(resolveContainedTarget(path.join(kp(), 'index.md'), kp())).toEqual({ ok: false, reason: 'escaped' });
  });

  it('reports an existing target that is not a regular file as unreadable', () => {
    mkdirSync(path.join(kp(), 'index.md'), { recursive: true });
    expect(resolveContainedTarget(path.join(kp(), 'index.md'), kp())).toEqual({ ok: false, reason: 'unreadable' });
  });

  it('resolves a missing file through its nearest existing ancestor', () => {
    mkdirSync(kp(), { recursive: true });
    expect(resolveContainedTarget(path.join(kp(), 'modules', 'lib', 'README.md'), kp())).toEqual({
      ok: true,
      path: path.join(real(kp()), 'modules', 'lib', 'README.md'),
    });
  });

  it('reports a missing file under a directory symlinked outside the root as escaped', () => {
    mkdirSync(path.join(tmpDir, 'outside', 'mods'), { recursive: true });
    mkdirSync(kp(), { recursive: true });
    symlinkSync(path.join(tmpDir, 'outside', 'mods'), path.join(kp(), 'modules'));
    expect(resolveContainedTarget(path.join(kp(), 'modules', 'lib', 'README.md'), kp())).toEqual({
      ok: false,
      reason: 'escaped',
    });
  });

  it('resolves a missing file under a directory symlinked inside the root to the real directory', () => {
    mkdirSync(path.join(kp(), 'real-mods'), { recursive: true });
    symlinkSync(path.join(kp(), 'real-mods'), path.join(kp(), 'modules'));
    expect(resolveContainedTarget(path.join(kp(), 'modules', 'lib', 'README.md'), kp())).toEqual({
      ok: true,
      path: path.join(real(path.join(kp(), 'real-mods')), 'lib', 'README.md'),
    });
  });

  it('reports a missing file under a dangling directory symlink as unreadable, naming the link', () => {
    mkdirSync(kp(), { recursive: true });
    symlinkSync(path.join(kp(), 'missing'), path.join(kp(), 'modules'));
    expect(resolveContainedTarget(path.join(kp(), 'modules', 'lib', 'README.md'), kp())).toEqual({
      ok: false,
      reason: 'unreadable',
      danglingLink: path.join(kp(), 'modules'),
    });
  });

  it('reports a root that is itself a dangling symlink as unreadable, naming the root', () => {
    symlinkSync(path.join(tmpDir, 'gone'), kp());
    expect(resolveContainedTarget(path.join(kp(), 'modules', 'lib', 'README.md'), kp())).toEqual({
      ok: false,
      reason: 'unreadable',
      danglingLink: kp(),
    });
  });

  it('reports a dangling symlink above a missing root as unreadable, naming that link', () => {
    symlinkSync(path.join(tmpDir, 'gone'), path.join(tmpDir, 'kb'));
    const root = path.join(tmpDir, 'kb', 'ai-knowledge');
    expect(resolveContainedTarget(path.join(root, 'index.md'), root)).toEqual({
      ok: false,
      reason: 'unreadable',
      danglingLink: path.join(tmpDir, 'kb'),
    });
  });

  it('treats a dangling symlink target as absent and resolves its own location', () => {
    mkdirSync(kp(), { recursive: true });
    symlinkSync(path.join(tmpDir, 'outside', 'gone.md'), path.join(kp(), 'index.md'));
    expect(resolveContainedTarget(path.join(kp(), 'index.md'), kp())).toEqual({
      ok: true,
      path: path.join(real(kp()), 'index.md'),
    });
  });

  it('reports a missing target that lexically escapes an existing root as escaped', () => {
    mkdirSync(path.join(kp(), 'modules'), { recursive: true });
    expect(resolveContainedTarget(path.join(kp(), 'modules', '..', '..', 'outside', 'README.md'), kp())).toEqual({
      ok: false,
      reason: 'escaped',
    });
  });

  it('reports a missing target in a sibling directory sharing the root name prefix as escaped', () => {
    mkdirSync(kp(), { recursive: true });
    mkdirSync(`${kp()}-old`, { recursive: true });
    expect(resolveContainedTarget(path.join(`${kp()}-old`, 'x', 'README.md'), kp())).toEqual({
      ok: false,
      reason: 'escaped',
    });
  });

  // chmod has no effect on Windows, and root reads through mode 000
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'judges read access only for a target the caller will read',
    () => {
      write('knowledge/index.md', '# i\n');
      const target = path.join(kp(), 'index.md');
      chmodSync(target, 0o000);
      try {
        expect(resolveContainedTarget(target, kp(), { read: true })).toEqual({ ok: false, reason: 'no-read-access' });
        expect(resolveContainedTarget(target, kp())).toEqual({ ok: true, path: real(target) });
      } finally {
        chmodSync(target, 0o644);
      }
    },
  );

  it('resolves a missing file under an existing directory when the root is the filesystem root', () => {
    const fsRoot = path.parse(tmpDir).root;
    const target = path.join(tmpDir, 'missing', 'README.md');
    expect(resolveContainedTarget(target, fsRoot)).toEqual({
      ok: true,
      path: path.join(real(tmpDir), 'missing', 'README.md'),
    });
  });

  it('returns the configured path when the root does not exist yet', () => {
    const target = path.join(kp(), 'modules', 'lib', 'README.md');
    expect(resolveContainedTarget(target, kp())).toEqual({ ok: true, path: target });
  });

  it('judges containment against the realpath of a symlinked root', () => {
    write('real-knowledge/index.md', '# i\n');
    symlinkSync(path.join(tmpDir, 'real-knowledge'), kp());
    expect(resolveContainedTarget(path.join(kp(), 'index.md'), kp())).toEqual({
      ok: true,
      path: real(path.join(tmpDir, 'real-knowledge', 'index.md')),
    });
  });

  it('reports a target that is a symlink loop as unobservable, naming the link', () => {
    mkdirSync(kp(), { recursive: true });
    const loop = path.join(kp(), 'index.md');
    symlinkSync(loop, loop);
    expect(resolveContainedTarget(loop, kp())).toEqual({ ok: false, reason: 'unobservable', code: 'ELOOP', blockedAt: loop });
  });

  it('reports a target under a symlink loop as unobservable, naming the link', () => {
    mkdirSync(kp(), { recursive: true });
    const loop = path.join(kp(), 'modules');
    symlinkSync(loop, loop);
    expect(resolveContainedTarget(path.join(loop, 'lib', 'README.md'), kp())).toEqual({
      ok: false,
      reason: 'unobservable', code: 'ELOOP',
      blockedAt: loop,
    });
  });

  it('reports a target under a path component that is not a directory as unobservable, naming that file', () => {
    write('knowledge/modules/lib', 'not a directory\n');
    expect(resolveContainedTarget(path.join(kp(), 'modules', 'lib', 'README.md'), kp())).toEqual({
      ok: false,
      reason: 'unobservable', code: 'ENOTDIR',
      blockedAt: path.join(kp(), 'modules', 'lib'),
    });
  });

  it('reports a symlink whose target runs through a regular file as unobservable, naming the link', () => {
    write('knowledge/blocker', 'not a directory\n');
    const link = path.join(kp(), 'index.md');
    symlinkSync(path.join(kp(), 'blocker', 'index.md'), link);
    expect(resolveContainedTarget(link, kp(), { read: true })).toEqual({
      ok: false,
      reason: 'unobservable',
      code: 'ENOTDIR',
      blockedAt: link,
    });
  });

  it('counts the name limit in bytes, not characters', () => {
    mkdirSync(kp(), { recursive: true });
    const long = path.join(kp(), 'modules', '字'.repeat(100));
    expect(resolveContainedTarget(path.join(long, 'README.md'), kp())).toEqual({
      ok: false,
      reason: 'unobservable',
      code: 'ENAMETOOLONG',
      blockedAt: long,
    });
  });

  it('reports a missing root under a regular file as unobservable, naming that file', () => {
    write('blocker', 'not a directory\n');
    const root = path.join(tmpDir, 'blocker', 'knowledge');
    expect(resolveContainedTarget(path.join(root, 'modules', 'lib', 'README.md'), root)).toEqual({
      ok: false,
      reason: 'unobservable',
      code: 'ENOTDIR',
      blockedAt: path.join(tmpDir, 'blocker'),
    });
  });

  it.each([
    ['an existing', true],
    ['a missing', false],
  ])('reports a name longer than 255 bytes under %s modules directory as unobservable, naming it', (_label, withModules) => {
    mkdirSync(withModules ? path.join(kp(), 'modules') : kp(), { recursive: true });
    const long = path.join(kp(), 'modules', 'a'.repeat(256));
    expect(resolveContainedTarget(path.join(long, 'README.md'), kp())).toEqual({
      ok: false,
      reason: 'unobservable',
      code: 'ENAMETOOLONG',
      blockedAt: long,
    });
  });

  // PATH_MAX is 1024 on macOS and 4096 on Linux; Windows long paths behave differently
  it.skipIf(process.platform === 'win32')('reports a path too long to resolve as unobservable, naming the target', () => {
    mkdirSync(path.join(kp(), 'modules'), { recursive: true });
    const target = path.join(kp(), 'modules', ...Array.from({ length: 20 }, () => 'b'.repeat(250)), 'README.md');
    expect(resolveContainedTarget(target, kp())).toEqual({
      ok: false,
      reason: 'unobservable',
      code: 'ENAMETOOLONG',
      blockedAt: target,
    });
  });

  it('accepts a missing name of exactly 255 bytes', () => {
    mkdirSync(path.join(kp(), 'modules'), { recursive: true });
    const target = path.join(kp(), 'modules', 'a'.repeat(255), 'README.md');
    expect(resolveContainedTarget(target, kp())).toEqual({
      ok: true,
      path: path.join(real(path.join(kp(), 'modules')), 'a'.repeat(255), 'README.md'),
    });
  });

  // chmod has no effect on Windows, and root searches through mode 0600
  describe.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('without search permission', () => {
    const withMode = (dir: string, mode: number, body: () => void): void => {
      chmodSync(dir, mode);
      try {
        body();
      } finally {
        chmodSync(dir, 0o755);
      }
    };

    it('reports a target under a directory that denies search as unobservable, naming that directory', () => {
      write('knowledge/modules/lib/README.md', '# lib\n');
      const dir = path.join(kp(), 'modules', 'lib');
      withMode(dir, 0o600, () => {
        expect(resolveContainedTarget(path.join(dir, 'README.md'), kp(), { read: true })).toEqual({
          ok: false,
          reason: 'unobservable', code: 'EACCES',
          blockedAt: dir,
        });
      });
    });

    it('reports a target whose root sits under a directory that denies search as unobservable', () => {
      const up = path.join(tmpDir, 'up');
      const root = path.join(up, 'knowledge');
      mkdirSync(root, { recursive: true });
      withMode(up, 0o600, () => {
        expect(resolveContainedTarget(path.join(root, 'modules', 'lib', 'README.md'), root)).toEqual({
          ok: false,
          reason: 'unobservable', code: 'EACCES',
          blockedAt: up,
        });
      });
    });

    it('reports a symlink whose target sits under a directory that denies search as unobservable, naming the link', () => {
      write('knowledge/hidden/index.md', '# i\n');
      const link = path.join(kp(), 'index.md');
      symlinkSync(path.join(kp(), 'hidden', 'index.md'), link);
      withMode(path.join(kp(), 'hidden'), 0o600, () => {
        expect(resolveContainedTarget(link, kp(), { read: true })).toEqual({
          ok: false,
          reason: 'unobservable', code: 'EACCES',
          blockedAt: link,
        });
      });
    });
  });
});

describe('projectRelativePath (REQ-LIB-015)', () => {
  it('resolves every literal spelling of a path to one POSIX project-relative path', () => {
    for (const spec of ['src/lib', './src/lib', 'src/lib/', 'src/lib/.', 'src//lib', 'src/../src/lib']) {
      expect(projectRelativePath('/proj', spec, path.posix)).toBe('src/lib');
    }
  });

  it('uses forward slashes on Windows so the result matches the paths git prints', () => {
    for (const spec of ['src/lib', './src/lib', 'src/lib/', 'src//lib', 'src/../src/lib', 'src\\lib']) {
      expect(projectRelativePath('C:\\proj', spec, path.win32)).toBe('src/lib');
    }
  });

  it('keeps the root and escapes recognizable for the containment check', () => {
    expect(projectRelativePath('/proj', '.', path.posix)).toBe('');
    expect(projectRelativePath('/proj', '../other', path.posix)).toBe('../other');
  });
});

describe('escapesProject (REQ-LIB-014)', () => {
  it('judges an escape by path segment, not by string prefix', () => {
    expect(escapesProject('..', path.posix)).toBe(true);
    expect(escapesProject('../a', path.posix)).toBe(true);
    expect(escapesProject('/abs', path.posix)).toBe(true);
    expect(escapesProject('..cache/x', path.posix)).toBe(false);
    expect(escapesProject('a/..b', path.posix)).toBe(false);
    expect(escapesProject('', path.posix)).toBe(false);
  });

  it('treats another drive as an escape on Windows', () => {
    expect(escapesProject(projectRelativePath('C:\\proj', 'D:\\x', path.win32), path.win32)).toBe(true);
    expect(escapesProject(projectRelativePath('C:\\proj', 'src\\..\\..\\x', path.win32), path.win32)).toBe(true);
  });
});

describe('classifyModulePathSpec (REQ-LIB-015, REQ-LIB-107)', () => {
  const classify = (raw: string) => classifyModulePathSpec(raw, '/proj', path.posix);

  it('resolves every literal spelling, the project root included, to its project-relative path', () => {
    const cases: Array<[string, string]> = [
      ['.', ''], ['./', ''], ['src/..', ''], ['./x', 'x'], ['x/', 'x'], ['x/.', 'x'], ['x//y', 'x/y'],
      ['x/../x', 'x'], ['..cache/x', '..cache/x'], ['/proj/src', 'src'], ['app/[id]', 'app/[id]'], ['src/?.ts', 'src/?.ts'],
    ];
    for (const [raw, rel] of cases) expect(classify(raw), raw).toEqual({ kind: 'literal', rel });
  });

  it('hands a glob to git exactly as written', () => {
    for (const raw of ['src/*.ts', '**/name/**', './src/**', 'src//**', 'packages/*/src/**', 'app/[[]id]/**']) {
      expect(classify(raw), raw).toEqual({ kind: 'glob', raw });
    }
  });

  it('refuses each unsupported spelling with its reason and a rewrite hint', () => {
    const cases: Array<[string, string]> = [
      ['../x', 'outside'], ['/elsewhere', 'outside'], ['../x/**', 'outside'], ['/elsewhere/**', 'outside'],
      ['src/../../x/**', 'outside'], [':(top)x', 'magic'], [':src', 'magic'], ['src/{a,b}/**', 'brace'],
      ['*/..', 'dotdot'], ['src/*/../a/**', 'dotdot'], ['/proj/src/**', 'absolute'],
    ];
    for (const [raw, reason] of cases) {
      const spec = classify(raw);
      expect(spec.kind, raw).toBe('refused');
      if (spec.kind !== 'refused') continue;
      expect(spec.reason, raw).toBe(reason);
      expect(spec.hint.length, raw).toBeGreaterThan(0);
    }
  });

  it('splits glob segments on a backslash too on Windows', () => {
    expect(classifyModulePathSpec('src\\..\\..\\x\\**', 'C:\\proj', path.win32)).toMatchObject({ kind: 'refused', reason: 'outside' });
    expect(classifyModulePathSpec('src\\*\\..\\a\\**', 'C:\\proj', path.win32)).toMatchObject({ kind: 'refused', reason: 'dotdot' });
    expect(classifyModulePathSpec('C:\\proj\\src\\**', 'C:\\proj', path.win32)).toMatchObject({ kind: 'refused', reason: 'absolute' });
  });
});
