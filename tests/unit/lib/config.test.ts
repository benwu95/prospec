import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { vol } from 'memfs';
import { resolveConfigPath, readConfig, validateConfig, writeConfig, resolveBasePaths, isArtifactLanguageUnset, resolveKnowledgeTokenBudget, resolveTestCommand, resolveTestTimeoutMs, resolveTestQueueWaitMs, resolveTestQueueLeaseMs, resolveMaxStationRetries, resolveMaxVerifierConfirmations, resolvePauseAt, resolveAlwaysEscalate } from '../../../src/lib/config.js';
import { ConfigNotFound, ConfigInvalid, PauseAtInvalid, AlwaysEscalateInvalid, TestTimeoutInvalid, TestQueueSettingInvalid } from '../../../src/types/errors.js';
import { DEFAULT_TEST_QUEUE_LEASE_MS, DEFAULT_TEST_QUEUE_WAIT_MS, MAX_TEST_QUEUE_MS, MIN_TEST_QUEUE_LEASE_MS } from '../../../src/types/test-queue.js';
import { DEFAULT_TEST_TIMEOUT_MS } from '../../../src/lib/test-runner.js';
import { DEFAULT_KNOWLEDGE_TOKEN_BUDGET, DEFAULT_MAX_STATION_RETRIES, MAX_TEST_TIMEOUT_MS, ProspecConfigSchema, SHIPPED_BUDGET_FIELDS, isShippedBudgetField, type ProspecConfig } from '../../../src/types/config.js';

vi.mock('node:fs', async () => {
  const memfs = await import('memfs');
  return { ...memfs.fs, default: memfs.fs };
});

beforeEach(() => {
  vol.reset();
});

describe('resolveMaxVerifierConfirmations', () => {
  it('uses the shared default or a positive safe integer', () => {
    expect(resolveMaxVerifierConfirmations()).toEqual({ limit: 1 });
    expect(resolveMaxVerifierConfirmations({ workflow: { max_verifier_confirmations: 2 } })).toEqual({ limit: 2 });
  });

  it.each([0, -1, 1.2, '2', null, false, Number.MAX_SAFE_INTEGER + 1])('diagnoses %j without disabling the limit', value => {
    expect(resolveMaxVerifierConfirmations({ workflow: { max_verifier_confirmations: value } }))
      .toEqual({ limit: 1, diagnostic: expect.stringContaining('workflow.max_verifier_confirmations') });
  });
});

describe('resolveConfigPath', () => {
  it('should resolve to .prospec.yaml in the given directory', () => {
    const result = resolveConfigPath('/my/project');
    expect(result).toBe('/my/project/.prospec.yaml');
  });

  it('should use cwd when no directory is provided', () => {
    const result = resolveConfigPath();
    // pin the cwd-based resolution, not just the constant filename suffix
    expect(result).toBe(path.join(process.cwd(), '.prospec.yaml'));
  });
});

describe('validateConfig', () => {
  it('should validate a correct config', () => {
    const yaml = `
project:
  name: my-project
`;
    const config = validateConfig(yaml);
    expect(config.project.name).toBe('my-project');
  });

  it('should accept optional fields', () => {
    const yaml = `
project:
  name: test
tech_stack:
  language: typescript
agents:
  - claude
  - antigravity
`;
    const config = validateConfig(yaml);
    expect(config.tech_stack?.language).toBe('typescript');
    expect(config.agents).toEqual(['claude', 'antigravity']);
  });

  it('should throw ConfigInvalid when project.name is missing', () => {
    const yaml = `
project:
  version: "1.0"
`;
    expect(() => validateConfig(yaml)).toThrow(ConfigInvalid);
  });

  it('should throw ConfigInvalid for completely invalid structure', () => {
    const yaml = `foo: bar`;
    expect(() => validateConfig(yaml)).toThrow(ConfigInvalid);
  });

  it('should passthrough unknown fields without error', () => {
    const yaml = `
project:
  name: test
custom_field: value
`;
    const config = validateConfig(yaml);
    expect(config.project.name).toBe('test');
    expect((config as Record<string, unknown>)['custom_field']).toBe('value');
  });

  it('should accept valid agent names', () => {
    const yaml = `
project:
  name: test
agents:
  - claude
  - antigravity
  - copilot
  - codex
`;
    const config = validateConfig(yaml);
    expect(config.agents).toEqual(['claude', 'antigravity', 'copilot', 'codex']);
  });
});

describe('readConfig', () => {
  it('should read and validate an existing config', async () => {
    vol.fromJSON({
      '/project/.prospec.yaml': 'project:\n  name: test-project\n',
    });
    const config = await readConfig('/project');
    expect(config.project.name).toBe('test-project');
  });

  it('should throw ConfigNotFound when file does not exist', async () => {
    vol.fromJSON({}, '/');
    await expect(readConfig('/project')).rejects.toThrow(ConfigNotFound);
  });

  it('should throw ConfigInvalid for invalid content', async () => {
    vol.fromJSON({
      '/project/.prospec.yaml': 'invalid: true\n',
    });
    await expect(readConfig('/project')).rejects.toThrow(ConfigInvalid);
  });
});

describe('resolveBasePaths', () => {
  it('should fall back to DEFAULT_BASE_DIR (prospec) when base_dir is absent', () => {
    const config = { project: { name: 'test' } };
    const result = resolveBasePaths(config, '/project');
    expect(result.baseDir).toBe('/project/prospec');
    expect(result.knowledgePath).toBe('/project/prospec/ai-knowledge');
    expect(result.constitutionPath).toBe('/project/prospec/CONSTITUTION.md');
    expect(result.specsPath).toBe('/project/prospec/specs');
  });

  it('should use configured base_dir', () => {
    // base_dir must DIFFER from DEFAULT_BASE_DIR ('prospec') or this cannot tell
    // "configured value applied" from "default used".
    const config = { project: { name: 'test' }, paths: { base_dir: 'my-docs' } };
    const result = resolveBasePaths(config, '/project');
    expect(result.baseDir).toBe('/project/my-docs');
    expect(result.knowledgePath).toBe('/project/my-docs/ai-knowledge');
    expect(result.constitutionPath).toBe('/project/my-docs/CONSTITUTION.md');
    expect(result.specsPath).toBe('/project/my-docs/specs');
  });

  it('derives the Knowledge directory from base_dir, ignoring a knowledge.base_path value', () => {
    const config = {
      project: { name: 'test' },
      paths: { base_dir: 'prospec' },
      knowledge: { base_path: 'custom/knowledge' },
    };
    const result = resolveBasePaths(config, '/project');
    expect(result.baseDir).toBe('/project/prospec');
    expect(result.knowledgePath).toBe('/project/prospec/ai-knowledge');
    expect(result.constitutionPath).toBe('/project/prospec/CONSTITUTION.md');
  });
});

describe('resolveKnowledgeTokenBudget', () => {
  it('falls back to DEFAULT_KNOWLEDGE_TOKEN_BUDGET when knowledge.token_budget is unset', () => {
    const budget = resolveKnowledgeTokenBudget({ project: { name: 't' } } as ProspecConfig);
    expect(budget).toEqual({ ...DEFAULT_KNOWLEDGE_TOKEN_BUDGET });
  });

  it('overrides only the fields set in knowledge.token_budget, keeping defaults for the rest', () => {
    const budget = resolveKnowledgeTokenBudget({
      project: { name: 't' },
      knowledge: { token_budget: { l1_per_file: 9999 } },
    } as ProspecConfig);
    expect(budget.l1_per_file).toBe(9999);
    expect(budget.l2_per_module).toBe(DEFAULT_KNOWLEDGE_TOKEN_BUDGET.l2_per_module);
    expect(budget.readme_max_lines).toBe(DEFAULT_KNOWLEDGE_TOKEN_BUDGET.readme_max_lines);
  });

  // The resolver derives its field list from DEFAULT_KNOWLEDGE_TOKEN_BUDGET, so a
  // threshold the SCHEMA accepts but the default omits is parsed, then silently
  // ignored — an override the user wrote and nothing honours. The schema is a
  // strict subset of the default by design: the difference must be EXACTLY the
  // shipped fields, so neither a schema-only key nor a re-added shipped key can
  // slip through.
  it('keeps TokenBudgetSchema at DEFAULT_KNOWLEDGE_TOKEN_BUDGET minus exactly the shipped fields', () => {
    const schemaKeys = Object.keys(
      (ProspecConfigSchema.shape.knowledge.unwrap().shape.token_budget.unwrap() as {
        shape: Record<string, unknown>;
      }).shape,
    ).sort();
    const expected = Object.keys(DEFAULT_KNOWLEDGE_TOKEN_BUDGET)
      .filter((k) => !isShippedBudgetField(k))
      .sort();
    expect(schemaKeys).toEqual(expected);
  });

  it('honours an override of EVERY schema-declared field and keeps the shipped fields at DEFAULT', () => {
    const overrides = Object.fromEntries(
      Object.keys(DEFAULT_KNOWLEDGE_TOKEN_BUDGET).map((k, i) => [k, 10_000 + i]),
    );
    const budget = resolveKnowledgeTokenBudget({
      project: { name: 't' },
      knowledge: { token_budget: overrides },
    } as ProspecConfig);
    const expected: Record<string, number> = { ...overrides };
    for (const shipped of SHIPPED_BUDGET_FIELDS) expected[shipped] = DEFAULT_KNOWLEDGE_TOKEN_BUDGET[shipped];
    expect(budget).toEqual(expected);
  });

  it('ignores a written skill_per_file / reference_per_file — the shipped value wins', () => {
    const budget = resolveKnowledgeTokenBudget({
      project: { name: 't' },
      knowledge: { token_budget: { skill_per_file: 5000, reference_per_file: 9000 } as Record<string, number> },
    } as ProspecConfig);
    expect(budget.skill_per_file).toBe(DEFAULT_KNOWLEDGE_TOKEN_BUDGET.skill_per_file);
    expect(budget.skill_per_file).toBe(12500);
    expect(budget.reference_per_file).toBe(DEFAULT_KNOWLEDGE_TOKEN_BUDGET.reference_per_file);
  });
});

describe('resolveTestCommand (REQ-LIB-033)', () => {
  const cfg = (tech: Record<string, string> = {}): ProspecConfig =>
    ({ project: { name: 't' }, tech_stack: tech }) as ProspecConfig;

  it('prefers an explicit tech_stack.test_command', () => {
    vol.fromJSON({ '/p/package.json': JSON.stringify({ scripts: { test: 'vitest run' } }) });
    expect(resolveTestCommand(cfg({ test_command: 'pytest -q', package_manager: 'pnpm' }), '/p')).toBe('pytest -q');
  });

  it('falls back to `<package_manager> test` when package.json declares a test script', () => {
    vol.fromJSON({ '/p/package.json': JSON.stringify({ scripts: { test: 'vitest run' } }) });
    expect(resolveTestCommand(cfg({ package_manager: 'pnpm' }), '/p')).toBe('pnpm test');
  });

  it('defaults the package manager to npm when unset', () => {
    vol.fromJSON({ '/p/package.json': JSON.stringify({ scripts: { test: 'vitest run' } }) });
    expect(resolveTestCommand(cfg(), '/p')).toBe('npm test');
  });

  it('returns null when there is no command to run (no declaration, no test script)', () => {
    vol.fromJSON({ '/p/package.json': JSON.stringify({ scripts: { build: 'tsc' } }) });
    expect(resolveTestCommand(cfg({ package_manager: 'pnpm' }), '/p')).toBeNull();
  });

  it('returns null when package.json is absent or malformed', () => {
    expect(resolveTestCommand(cfg({ package_manager: 'pnpm' }), '/p')).toBeNull();
    vol.fromJSON({ '/q/package.json': '{ not json' });
    expect(resolveTestCommand(cfg({ package_manager: 'pnpm' }), '/q')).toBeNull();
  });

  it('treats an empty/whitespace test_command as unset, never an empty argv', () => {
    vol.fromJSON({ '/p/package.json': JSON.stringify({ scripts: { test: 'vitest run' } }) });
    expect(resolveTestCommand(cfg({ test_command: '   ', package_manager: 'pnpm' }), '/p')).toBe('pnpm test');
    vol.fromJSON({ '/r/package.json': JSON.stringify({ scripts: {} }) });
    expect(resolveTestCommand(cfg({ test_command: '' }), '/r')).toBeNull();
  });
});

describe('resolveTestTimeoutMs (REQ-TYPES-116)', () => {
  const cfg = (value?: unknown): ProspecConfig =>
    ({ project: { name: 't' }, tech_stack: value === undefined ? {} : { test_timeout_ms: value } }) as ProspecConfig;

  it('falls back to the shipped default when the key is absent', () => {
    expect(resolveTestTimeoutMs(cfg())).toBe(DEFAULT_TEST_TIMEOUT_MS);
    expect(resolveTestTimeoutMs({ project: { name: 't' } } as ProspecConfig)).toBe(DEFAULT_TEST_TIMEOUT_MS);
  });

  it('returns an integer within 1..MAX_TEST_TIMEOUT_MS as configured', () => {
    expect(resolveTestTimeoutMs(cfg(1))).toBe(1);
    expect(resolveTestTimeoutMs(cfg(3_600_000))).toBe(3_600_000);
    expect(resolveTestTimeoutMs(cfg(MAX_TEST_TIMEOUT_MS))).toBe(MAX_TEST_TIMEOUT_MS);
  });

  it.each([
    ['zero', 0],
    ['negative', -1],
    ['fractional', 1.5],
    ['above the 32-bit timer range', MAX_TEST_TIMEOUT_MS + 1],
    ['a duration string', '30m'],
    ['a numeric string', '900000'],
    ['null', null],
  ])('throws TestTimeoutInvalid for %s rather than falling back', (_label, value) => {
    expect(() => resolveTestTimeoutMs(cfg(value))).toThrow(TestTimeoutInvalid);
  });

  it.each([['.nan', 'NaN'], ['.inf', 'Infinity']])('names a YAML %s value as %s rather than null', (yaml, printed) => {
    const config = validateConfig(`project:\n  name: t\ntech_stack:\n  test_timeout_ms: ${yaml}\n`);
    expect(() => resolveTestTimeoutMs(config)).toThrow(`tech_stack.test_timeout_ms: ${printed}`);
  });

  it('names a self-referencing YAML alias instead of failing to serialize it', () => {
    const config = validateConfig('project:\n  name: t\ntech_stack:\n  test_timeout_ms: &loop [*loop]\n');
    expect(() => resolveTestTimeoutMs(config)).toThrow(TestTimeoutInvalid);
  });

  it('leaves an invalid value readable by validateConfig, so only the record-tests path refuses it', () => {
    const config = validateConfig('project:\n  name: t\ntech_stack:\n  test_timeout_ms: soon\n');
    expect(config.tech_stack?.test_timeout_ms).toBe('soon');
  });
});

describe('test queue settings (REQ-TYPES-119)', () => {
  const cfg = (tech?: Record<string, unknown>): ProspecConfig =>
    ({ project: { name: 't' }, ...(tech === undefined ? {} : { tech_stack: tech }) }) as ProspecConfig;

  it('falls back to the shipped defaults when the keys are absent', () => {
    expect(resolveTestQueueWaitMs(cfg())).toBe(DEFAULT_TEST_QUEUE_WAIT_MS);
    expect(resolveTestQueueWaitMs(cfg({}))).toBe(DEFAULT_TEST_QUEUE_WAIT_MS);
    expect(resolveTestQueueLeaseMs(cfg())).toBe(DEFAULT_TEST_QUEUE_LEASE_MS);
    expect(resolveTestQueueLeaseMs(cfg({}))).toBe(DEFAULT_TEST_QUEUE_LEASE_MS);
  });

  it('returns a configured integer inside each range, including a zero wait', () => {
    expect(resolveTestQueueWaitMs(cfg({ test_queue_wait_ms: 0 }))).toBe(0);
    expect(resolveTestQueueWaitMs(cfg({ test_queue_wait_ms: MAX_TEST_QUEUE_MS }))).toBe(MAX_TEST_QUEUE_MS);
    expect(resolveTestQueueLeaseMs(cfg({ test_queue_lease_ms: MIN_TEST_QUEUE_LEASE_MS }))).toBe(MIN_TEST_QUEUE_LEASE_MS);
    expect(resolveTestQueueLeaseMs(cfg({ test_queue_lease_ms: MAX_TEST_QUEUE_MS }))).toBe(MAX_TEST_QUEUE_MS);
  });

  it.each([['negative', -1], ['fractional', 1.5], ['above the range', MAX_TEST_QUEUE_MS + 1], ['a string', '60000'], ['null', null]])(
    'throws for a wait that is %s, naming the key', (_label, value) => {
      const act = () => resolveTestQueueWaitMs(cfg({ test_queue_wait_ms: value }));
      expect(act).toThrow(TestQueueSettingInvalid);
      expect(act).toThrow('tech_stack.test_queue_wait_ms');
    });

  it.each([['below the minimum', MIN_TEST_QUEUE_LEASE_MS - 1], ['zero', 0], ['fractional', 30_000.5], ['above the range', MAX_TEST_QUEUE_MS + 1], ['a string', '5m'], ['null', null]])(
    'throws for a lease that is %s, naming the key', (_label, value) => {
      const act = () => resolveTestQueueLeaseMs(cfg({ test_queue_lease_ms: value }));
      expect(act).toThrow(TestQueueSettingInvalid);
      expect(act).toThrow('tech_stack.test_queue_lease_ms');
    });

  it('keeps a mistyped value readable by validateConfig and free of an unknown-field diagnostic', () => {
    const config = validateConfig('project:\n  name: t\ntech_stack:\n  test_queue_wait_ms: soon\n  test_queue_lease_ms: later\n');
    expect(config.tech_stack?.test_queue_wait_ms).toBe('soon');
    expect(config.tech_stack?.test_queue_lease_ms).toBe('later');
  });
});

describe('writeConfig', () => {
  it('should write config to .prospec.yaml', async () => {
    vol.fromJSON({}, '/');
    vol.mkdirSync('/project', { recursive: true });
    await writeConfig({ project: { name: 'test' } }, '/project');
    const content = fs.readFileSync('/project/.prospec.yaml', 'utf-8');
    expect(content).toContain('name: test');
  });

  it('should overwrite existing config', async () => {
    vol.fromJSON({
      '/project/.prospec.yaml': 'project:\n  name: old\n',
    });
    await writeConfig({ project: { name: 'new' } }, '/project');
    const content = fs.readFileSync('/project/.prospec.yaml', 'utf-8');
    expect(content).toContain('name: new');
  });

  it('preserves comments and untouched lines when only one value changes', async () => {
    vol.fromJSON({
      '/project/.prospec.yaml':
        '# Prospec project config\nversion: 0.1.0\nproject:\n  name: demo # the project name\nagents:\n  - claude\n',
    });
    // Mirror what `prospec upgrade` does: read, bump version, write back.
    const cfg = await readConfig('/project');
    cfg.version = '0.4.1';
    await writeConfig(cfg, '/project');
    const content = fs.readFileSync('/project/.prospec.yaml', 'utf-8');
    expect(content).toContain('# Prospec project config'); // top-level comment kept
    expect(content).toContain('# the project name'); // inline comment kept
    expect(content).toContain('version: 0.4.1'); // changed value applied
    expect(content).not.toContain('0.1.0'); // old value gone
  });

  it('adds a new key in place without dropping existing comments', async () => {
    vol.fromJSON({
      '/project/.prospec.yaml': '# header\nproject:\n  name: demo\n',
    });
    const cfg = await readConfig('/project');
    cfg.artifact_language = 'Traditional Chinese (Taiwan)';
    await writeConfig(cfg, '/project');
    const content = fs.readFileSync('/project/.prospec.yaml', 'utf-8');
    expect(content).toContain('# header');
    expect(content).toContain('artifact_language: Traditional Chinese (Taiwan)');
    expect(content).toContain('name: demo');
  });

  it('deletes a key that is no longer present in the config object', async () => {
    vol.fromJSON({
      '/project/.prospec.yaml': 'project:\n  name: demo\nartifact_language: English\n',
    });
    const cfg = await readConfig('/project');
    delete cfg.artifact_language;
    await writeConfig(cfg, '/project');
    const content = fs.readFileSync('/project/.prospec.yaml', 'utf-8');
    expect(content).not.toContain('artifact_language');
    expect(content).toContain('name: demo');
  });
});

describe('artifact_language and skill_triggers config fields', () => {
  it('accepts a config without the new optional fields (backward compatible)', () => {
    const config = validateConfig('project:\n  name: legacy\n');
    expect(config.artifact_language).toBeUndefined();
    expect(config.skill_triggers).toBeUndefined();
  });

  it('accepts artifact_language as a free-form string', () => {
    const config = validateConfig(
      'project:\n  name: test\nartifact_language: Traditional Chinese (Taiwan)\n',
    );
    expect(config.artifact_language).toBe('Traditional Chinese (Taiwan)');
  });

  it('accepts skill_triggers as a map of skill name to word list', () => {
    const config = validateConfig(
      'project:\n  name: test\nskill_triggers:\n  prospec-explore: [探索, 比較]\n',
    );
    expect(config.skill_triggers).toEqual({ 'prospec-explore': ['探索', '比較'] });
  });

  it('rejects skill_triggers whose values are not string arrays', () => {
    expect(() =>
      validateConfig(
        'project:\n  name: test\nskill_triggers:\n  prospec-explore: not-an-array\n',
      ),
    ).toThrow(ConfigInvalid);
  });

  it('reads `version` as the prospec version the project uses', () => {
    const config = validateConfig('version: 0.3.2\nproject:\n  name: test\n');
    expect(config.version).toBe('0.3.2');
  });

  it('validates a legacy config (version: "1.0" or absent) for backward compatibility', () => {
    expect(validateConfig('version: "1.0"\nproject:\n  name: test\n').version).toBe('1.0');
    expect(validateConfig('project:\n  name: test\n').version).toBeUndefined();
  });
});

describe('isArtifactLanguageUnset', () => {
  it('is true when artifact_language is absent (a pre-feature project)', () => {
    const config = validateConfig('project:\n  name: legacy\n');
    expect(isArtifactLanguageUnset(config)).toBe(true);
  });

  it('is true when artifact_language is blank or whitespace-only', () => {
    expect(isArtifactLanguageUnset(validateConfig('project:\n  name: t\nartifact_language: ""\n'))).toBe(true);
    expect(isArtifactLanguageUnset(validateConfig('project:\n  name: t\nartifact_language: "   "\n'))).toBe(true);
  });

  it('is false for an explicit language — even the default English (a deliberate choice)', () => {
    expect(isArtifactLanguageUnset(validateConfig('project:\n  name: t\nartifact_language: English\n'))).toBe(false);
    expect(
      isArtifactLanguageUnset(validateConfig('project:\n  name: t\nartifact_language: Traditional Chinese (Taiwan)\n')),
    ).toBe(false);
  });
});

describe('US-3 schema cleanup: dead fields removed, top-level loose preserved', () => {
  it('still parses a config that carries the removed nested dead keys, but strips them from the result', () => {
    // project.version, knowledge.files, and an extra paths.* key were all dead
    // (no runtime reader) and are removed from the schema — a config that still
    // carries them must validate (Zod strips unknown nested keys), never error.
    const config = validateConfig(
      [
        'project:',
        '  name: test',
        '  version: "9.9"',
        'knowledge:',
        '  base_path: docs/ai-knowledge',
        '  files:',
        '    - readme',
        'paths:',
        '  base_dir: docs',
        '  extra_path: whatever',
        '',
      ].join('\n'),
    );
    expect(config.project.name).toBe('test');
    expect((config.project as Record<string, unknown>)['version']).toBeUndefined();
    expect((config.knowledge as Record<string, unknown> | undefined)?.['files']).toBeUndefined();
    expect((config.paths as Record<string, unknown> | undefined)?.['extra_path']).toBeUndefined();
    // a live nested field alongside the stripped ones still resolves
    expect(config.paths?.base_dir).toBe('docs');
    expect(config.knowledge?.base_path).toBe('docs/ai-knowledge');
  });

  it('keeps preserving unknown TOP-LEVEL keys via .loose() (a tested extensibility point, not dead)', () => {
    const config = validateConfig('project:\n  name: test\ncustom_field: value\n');
    expect((config as Record<string, unknown>)['custom_field']).toBe('value');
  });
});

describe('resolveMaxStationRetries (REQ-LIB-082, REQ-TESTS-122)', () => {
  it('falls back to DEFAULT_MAX_STATION_RETRIES (3) when config is null or undefined', () => {
    expect(resolveMaxStationRetries(null)).toBe(DEFAULT_MAX_STATION_RETRIES);
    expect(resolveMaxStationRetries(undefined)).toBe(DEFAULT_MAX_STATION_RETRIES);
    expect(resolveMaxStationRetries()).toBe(3);
  });

  it('falls back to DEFAULT_MAX_STATION_RETRIES when workflow or max_station_retries is unset', () => {
    const config = validateConfig('project:\n  name: test\n');
    expect(resolveMaxStationRetries(config)).toBe(DEFAULT_MAX_STATION_RETRIES);

    const configWithEmptyWorkflow: ProspecConfig = {
      project: { name: 'test' },
      workflow: {},
    };
    expect(resolveMaxStationRetries(configWithEmptyWorkflow)).toBe(DEFAULT_MAX_STATION_RETRIES);
  });

  it('resolves a positive integer when explicitly configured', () => {
    const config = validateConfig('project:\n  name: test\nworkflow:\n  max_station_retries: 5\n');
    expect(resolveMaxStationRetries(config)).toBe(5);

    const configMin: ProspecConfig = {
      project: { name: 'test' },
      workflow: { max_station_retries: 1 },
    };
    expect(resolveMaxStationRetries(configMin)).toBe(1);
  });

  it('falls back to DEFAULT_MAX_STATION_RETRIES when configured value is 0, negative, or non-integer', () => {
    const configZero: ProspecConfig = {
      project: { name: 'test' },
      workflow: { max_station_retries: 0 },
    };
    expect(resolveMaxStationRetries(configZero)).toBe(DEFAULT_MAX_STATION_RETRIES);

    const configNegative: ProspecConfig = {
      project: { name: 'test' },
      workflow: { max_station_retries: -1 },
    };
    expect(resolveMaxStationRetries(configNegative)).toBe(DEFAULT_MAX_STATION_RETRIES);

    const configFloat: ProspecConfig = {
      project: { name: 'test' },
      workflow: { max_station_retries: 3.5 },
    };
    expect(resolveMaxStationRetries(configFloat)).toBe(DEFAULT_MAX_STATION_RETRIES);

    const configNaN: ProspecConfig = {
      project: { name: 'test' },
      workflow: { max_station_retries: Number.NaN },
    };
    expect(resolveMaxStationRetries(configNaN)).toBe(DEFAULT_MAX_STATION_RETRIES);
  });
});

describe('resolveAlwaysEscalate (REQ-LIB-102)', () => {
  const withCategories = (always_escalate: unknown): ProspecConfig =>
    ({ project: { name: 'p' }, workflow: { always_escalate } }) as ProspecConfig;

  it('returns every category when the config or the key is absent', () => {
    for (const config of [null, undefined, { project: { name: 'p' } } as ProspecConfig, { project: { name: 'p' }, workflow: {} } as ProspecConfig]) {
      expect(resolveAlwaysEscalate(config)).toEqual(['re-scope', 'break-glass-override', 'breaking-change']);
    }
  });

  it('returns the configured categories in first-seen order without duplicates; empty is valid', () => {
    expect(resolveAlwaysEscalate(withCategories(['breaking-change', 're-scope', 'breaking-change']))).toEqual([
      'breaking-change', 're-scope',
    ]);
    expect(resolveAlwaysEscalate(withCategories([]))).toEqual([]);
  });

  it.each([['scalar', 're-scope'], ['map', { a: 1 }], ['non-string', [1]], ['unknown name', ['rescope']], ['null', null]])(
    'throws AlwaysEscalateInvalid for a %s',
    (_name, value) => {
      expect(() => resolveAlwaysEscalate(withCategories(value))).toThrow(AlwaysEscalateInvalid);
    },
  );
});

describe('resolvePauseAt (REQ-LIB-086)', () => {
  const withPause = (pause_at: unknown): ProspecConfig =>
    ({ project: { name: 'p' }, workflow: { pause_at } }) as ProspecConfig;

  // REQ-TESTS-124: every env state crossed with every config state. A set env decides
  // alone (the config is never read, so an invalid one never throws); an unset env
  // defers to the config.
  const ENV_STATES: Array<[string, string | undefined, string[] | 'throws' | 'config']> = [
    ['unset', undefined, 'config'],
    ['empty', '', []],
    ['whitespace', '   ', []],
    ['none', 'none', []],
    ['valid', 'plan', ['plan']],
    ['duplicated', 'plan, plan', ['plan']],
    ['invalid', 'bogus', 'throws'],
  ];
  const CONFIG_STATES: Array<[string, ProspecConfig | null, string[] | 'throws']> = [
    ['absent', null, []],
    ['valid', withPause(['plan']), ['plan']],
    ['invalid', withPause('plan'), 'throws'],
  ];
  const CROSS = ENV_STATES.flatMap(([envName, env, envExpect]) =>
    CONFIG_STATES.map(([configName, config, configExpect]) => ({
      envName, env, configName, config, expected: envExpect === 'config' ? configExpect : envExpect,
    })),
  );
  it.each(CROSS)('env $envName × config $configName', ({ env, config, expected }) => {
    const run = () => resolvePauseAt(config, env === undefined ? {} : { PROSPEC_PAUSE_AT: env });
    if (expected === 'throws') expect(run).toThrow(PauseAtInvalid);
    else expect(run()).toEqual(expected);
  });

  // REQ-LIB-086: a verified ai-proposed Premise pauses at plan unless the env decides; an
  // invalid config still throws, and a set env still never reads the config.
  it.each(CROSS)('env $envName × config $configName × ai-proposed Premise', ({ env, config, expected }) => {
    const run = () =>
      resolvePauseAt(config, env === undefined ? {} : { PROSPEC_PAUSE_AT: env }, { aiProposedPremise: true });
    const withPremise = env === undefined && expected !== 'throws' ? ['plan'] : expected;
    if (withPremise === 'throws') expect(run).toThrow(PauseAtInvalid);
    else expect(run()).toEqual(withPremise);
  });

  it('treats an absent or false Premise option exactly like the two-argument call', () => {
    for (const config of [null, withPause([]), withPause(['plan'])]) {
      expect(resolvePauseAt(config, {}, { aiProposedPremise: false })).toEqual(resolvePauseAt(config, {}));
      expect(resolvePauseAt(config, {}, {})).toEqual(resolvePauseAt(config, {}));
    }
  });

  it('resolves no pause when neither the env nor the config sets one', () => {
    expect(resolvePauseAt(null, {})).toEqual([]);
    expect(resolvePauseAt(undefined, {})).toEqual([]);
    expect(resolvePauseAt({ project: { name: 'p' } } as ProspecConfig, {})).toEqual([]);
    expect(resolvePauseAt(withPause([]), {})).toEqual([]);
  });

  it('reads workflow.pause_at when PROSPEC_PAUSE_AT is unset', () => {
    expect(resolvePauseAt(withPause(['plan']), {})).toEqual(['plan']);
    expect(resolvePauseAt(withPause([' plan ', 'plan', '']), {})).toEqual(['plan']);
  });

  it('lets a set PROSPEC_PAUSE_AT decide alone — empty and whitespace mean no pause', () => {
    expect(resolvePauseAt(withPause(['plan']), { PROSPEC_PAUSE_AT: '' })).toEqual([]);
    expect(resolvePauseAt(withPause(['plan']), { PROSPEC_PAUSE_AT: '   ' })).toEqual([]);
    expect(resolvePauseAt(null, { PROSPEC_PAUSE_AT: 'plan' })).toEqual(['plan']);
    expect(resolvePauseAt(withPause([]), { PROSPEC_PAUSE_AT: ' plan , plan ,' })).toEqual(['plan']);
    // an invalid config value is never read while the env decides
    expect(resolvePauseAt(withPause('bogus'), { PROSPEC_PAUSE_AT: '' })).toEqual([]);
  });

  it('reads PROSPEC_PAUSE_AT=none as no pause — the form Windows shells can pass — but only on its own', () => {
    expect(resolvePauseAt(withPause(['plan']), { PROSPEC_PAUSE_AT: 'none' })).toEqual([]);
    expect(resolvePauseAt(withPause(['plan']), { PROSPEC_PAUSE_AT: ' none ' })).toEqual([]);
    expect(() => resolvePauseAt(null, { PROSPEC_PAUSE_AT: 'none,plan' })).toThrow(PauseAtInvalid);
    expect(() => resolvePauseAt(withPause(['none']), {})).toThrow(PauseAtInvalid);
  });

  it('throws PauseAtInvalid naming the source and value for an unknown env station', () => {
    expect(() => resolvePauseAt(null, { PROSPEC_PAUSE_AT: 'plan,tasks' })).toThrow(PauseAtInvalid);
    try {
      resolvePauseAt(null, { PROSPEC_PAUSE_AT: 'bogus' });
      expect.unreachable();
    } catch (err) {
      expect((err as PauseAtInvalid).code).toBe('PAUSE_AT_INVALID');
      expect((err as PauseAtInvalid).message).toContain('PROSPEC_PAUSE_AT');
      expect((err as PauseAtInvalid).message).toContain('bogus');
      expect((err as PauseAtInvalid).suggestion).toContain('plan');
    }
  });

  it('throws for a config value of the wrong shape or an unknown station — never a silent no-pause', () => {
    for (const bad of ['plan', { plan: true }, [1], ['tasks']]) {
      expect(() => resolvePauseAt(withPause(bad), {}), JSON.stringify(bad)).toThrow(PauseAtInvalid);
    }
    expect(() => resolvePauseAt(withPause('plan'), {})).toThrow(/workflow\.pause_at/);
  });

  it('keeps a mistyped pause_at from failing the whole config parse', () => {
    const parsed = ProspecConfigSchema.safeParse({
      project: { name: 'p' },
      tech_stack: { language: 'typescript' },
      workflow: { pause_at: 'plan' },
    });
    expect(parsed.success).toBe(true);
  });

  it('keeps an absent or mistyped always_escalate from failing the whole config parse (REQ-TYPES-113)', () => {
    for (const workflow of [{}, { always_escalate: 're-scope' }, { always_escalate: { a: 1 } }, { always_escalate: [1] }]) {
      const parsed = ProspecConfigSchema.safeParse({ project: { name: 'p' }, tech_stack: { language: 'typescript' }, workflow });
      expect(parsed.success, JSON.stringify(workflow)).toBe(true);
    }
  });
});

