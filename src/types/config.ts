import { z } from 'zod';

/**
 * CLI output verbosity level.
 */
export type LogLevel = 'quiet' | 'normal' | 'verbose';

export interface ConfigDiagnostic {
  path: string[];
  suggestion?: string;
}

/**
 * ProspecConfig schema — validates .prospec.yaml
 *
 * Uses Zod 4 unified `error` parameter for custom messages.
 */

const TechStackSchema = z.object({
  language: z.string().optional(),
  framework: z.string().optional(),
  package_manager: z.string().optional(),
  /** The project's test command, e.g. `pnpm test` or `pytest -q`. Read by
   *  `resolveTestCommand` for `check --record-tests`; when unset it falls back to
   *  `<package_manager> test` for a project whose package.json declares a test
   *  script. Tokenized on whitespace and run without a shell, so shell syntax
   *  (pipes, `&&`, redirection) is deliberately unsupported. */
  test_command: z.string().optional(),
  // Wall-clock cap in milliseconds for that command. Shape-agnostic on purpose, like
  // `workflow.pause_at`: a mistyped value must not fail the whole config;
  // `resolveTestTimeoutMs` validates it and names the bad value.
  test_timeout_ms: z.unknown().optional(),
  // How long an entry waits for the repository test queue, and how long a waiter that
  // stopped polling keeps its place. Shape-agnostic like `test_timeout_ms`; validated by
  // `resolveTestQueueWaitMs` / `resolveTestQueueLeaseMs`.
  test_queue_wait_ms: z.unknown().optional(),
  test_queue_lease_ms: z.unknown().optional(),
}).optional();

/** Largest `tech_stack.test_timeout_ms`: the 32-bit signed maximum. A larger delay makes the
 *  runner's timer fire at once (measured on Node 24 and Bun 1.4.0: 2^31 fires within
 *  milliseconds), which would kill the command as it starts. */
export const MAX_TEST_TIMEOUT_MS = 2_147_483_647;

/**
 * Knowledge module partitioning strategies.
 *
 * - auto: AI determines best strategy based on project structure
 * - architecture: Split by src/ top-level directories (CLI tools, libs)
 * - domain: Split by business domain (frontend/backend apps)
 * - package: Split by workspace packages (monorepos)
 */
export const KNOWLEDGE_STRATEGIES = ['auto', 'architecture', 'domain', 'package'] as const;
export type KnowledgeStrategy = typeof KNOWLEDGE_STRATEGIES[number];

// Field names align with the index.md progressive-loading layers (L1/L2) plus the
// three surfaces measure-all-load-surfaces added, the single taxonomy the
// knowledge-size drift check enforces:
//   l1_per_file      — max tokens for each L1 file (index.md and each core convention)
//   l2_per_module    — max tokens for each L2 module file (README and each sub-module)
//   readme_max_lines — max lines for each L2 module file
//   spec_per_file    — max tokens for each Feature Spec (and product.md)
//   demand_knowledge_per_file — max tokens for each load-on-demand knowledge file
// The skill / reference budgets are NOT here: they describe the SKILL.md and
// reference files prospec itself ships, so a project cannot override them — see
// SHIPPED_BUDGET_FIELDS.
const TokenBudgetSchema = z.object({
  l1_per_file: z.number().optional(),
  l2_per_module: z.number().optional(),
  readme_max_lines: z.number().optional(),
  spec_per_file: z.number().optional(),
  demand_knowledge_per_file: z.number().optional(),
  headroom: z.number().min(0).max(1).optional(),
}).optional();

export type TokenBudget = z.infer<typeof TokenBudgetSchema>;

/**
 * Single source of truth for the knowledge-size drift check thresholds and the
 * numbers declared in index.md's progressive-loading table. `knowledge.token_budget`
 * in .prospec.yaml overrides the per-project fields; anything unset falls back here.
 *
 * The L1/L2 values were calibrated by slim-knowledge-l1-l2 (#64). `spec_per_file`
 * is 5x `l2_per_module` — a station loads one or two Feature Specs plus its own
 * instructions, and that trio should stay in the same order of magnitude as the
 * whole L1 layer; `demand_knowledge_per_file` is ~60% of the ~17.7k tokens at which
 * the lessons ledger's growth was noticed and compressed BY HAND (issue #119), so
 * the signal precedes the manual discovery it replaces.
 *
 * `skill_per_file` and `reference_per_file` are SHIPPED budgets: they describe the
 * SKILL.md and reference files prospec itself ships, so their only correct value is
 * the budget those files were authored against, and it moves with the release, not
 * with a project. 12,500 is the measured operational core of the multi-phase gate
 * skills after three slimming attempts; 4,000 clears the largest shipped reference
 * (~3,000 tokens) of the headroom band, once further slimming was judged to save too
 * little to be worth the churn. They are graded by `knowledge-size` only in
 * authoring projects, have no row in a project's loading table, and are never
 * read from `.prospec.yaml` (`SHIPPED_BUDGET_FIELDS`).
 */
export const DEFAULT_KNOWLEDGE_TOKEN_BUDGET = {
  l1_per_file: 1800,
  l2_per_module: 1000,
  readme_max_lines: 100,
  spec_per_file: 5000,
  demand_knowledge_per_file: 10000,
  skill_per_file: 12500,
  reference_per_file: 4000,
  headroom: 0.85,
} as const;

/**
 * Budget fields that ship with the prospec version and are not per-project
 * settings — absent from `TokenBudgetSchema`, skipped by the resolver, and flagged
 * by the `unjustified-budget-override` check when a project writes them anyway.
 * The schema's key set plus this list equals `DEFAULT_KNOWLEDGE_TOKEN_BUDGET`'s.
 */
export const SHIPPED_BUDGET_FIELDS = ['skill_per_file', 'reference_per_file'] as const satisfies readonly (keyof typeof DEFAULT_KNOWLEDGE_TOKEN_BUDGET)[];

export type ShippedBudgetField = (typeof SHIPPED_BUDGET_FIELDS)[number];

/** Type guard over `SHIPPED_BUDGET_FIELDS` — the one place the list is consulted by name. */
export function isShippedBudgetField(key: string): key is ShippedBudgetField {
  return (SHIPPED_BUDGET_FIELDS as readonly string[]).includes(key);
}

/** Resolved token/line budget (DEFAULT_KNOWLEDGE_TOKEN_BUDGET overridden by config). */
export interface KnowledgeSizeBudget {
  /** max tokens per L1 file (index.md + each core convention) */
  l1_per_file: number;
  /** max tokens per L2 module file — the README and each extracted sub-module alike */
  l2_per_module: number;
  /** max lines per L2 module file */
  readme_max_lines: number;
  /** max tokens per Feature Spec file (and product.md) */
  spec_per_file: number;
  /** max tokens per load-on-demand knowledge file (lessons ledger, playbook, ...) */
  demand_knowledge_per_file: number;
  /** max tokens per shipped SKILL.md — a version constant, not a project setting; graded only where the project authors skills */
  skill_per_file: number;
  /** max tokens per shipped skill reference — a version constant, not a project setting; graded only where the project authors skills */
  reference_per_file: number;
  /** headroom threshold (0.0 to 1.0) before early warning is emitted */
  headroom: number;
}

/**
 * Which load surface a measured knowledge file belongs to. Every kind is graded by
 * `KNOWLEDGE_SIZE_RULES`, so a kind added without a rule is a compile error.
 */
export const KNOWLEDGE_SIZE_KINDS = [
  'l1',
  'l2',
  'spec',
  'demand-knowledge',
  'skill',
  'reference',
] as const;
export type KnowledgeSizeKind = (typeof KNOWLEDGE_SIZE_KINDS)[number];

export interface KnowledgeSizeRule {
  /** budget field the item's token count is graded against */
  tokenKey: keyof KnowledgeSizeBudget;
  /** budget field the item's line count is graded against; absent → lines are not graded */
  lineKey?: keyof KnowledgeSizeBudget;
  /** how a finding names this surface */
  label: string;
  /** the named convergence path an over-budget file of this kind should take */
  remedy: string;
  /** whether `knowledge.size_ratchet` fails an over-budget file of this kind that grew past its merge-base size */
  ratchet: boolean;
}

/**
 * The one place a load surface's budget field, finding label and convergence path
 * are bound together. A WARN whose remedy is "please compress" is a signal nobody
 * can act on, so each kind names what to do instead (issue #135).
 */
export const KNOWLEDGE_SIZE_RULES = {
  l1: {
    tokenKey: 'l1_per_file',
    label: 'L1 file',
    remedy: 'trim it, or move detail down into the L2 file that owns it',
    ratchet: true,
  },
  l2: {
    tokenKey: 'l2_per_module',
    lineKey: 'readme_max_lines',
    label: 'L2 file',
    remedy: 'extract a content-rich, independent sub-area into a linked `{sub-module}.md` before lossy trimming',
    ratchet: true,
  },
  spec: {
    tokenKey: 'spec_per_file',
    label: 'Feature Spec',
    remedy: 'split it into per-story slices under `specs/features/{feature}/`, or retire superseded stories',
    ratchet: false,
  },
  'demand-knowledge': {
    tokenKey: 'demand_knowledge_per_file',
    label: 'load-on-demand knowledge file',
    remedy: "run prospec-learn's Staleness Sweep to retire entries that are mechanized, no longer applicable, or contradicted",
    ratchet: false,
  },
  skill: {
    tokenKey: 'skill_per_file',
    label: 'skill instruction file',
    remedy: 'move phase-specific prose out of the skill body into an on-demand reference',
    ratchet: false,
  },
  reference: {
    tokenKey: 'reference_per_file',
    label: 'skill reference',
    remedy: 'split it by phase, or fold the rarely-read part back into the skill that owns it',
    ratchet: false,
  },
} satisfies Record<KnowledgeSizeKind, KnowledgeSizeRule>;

/**
 * Which budget units a measured file exceeds — the ONE over-budget test, shared by the
 * knowledge-size ratchet (which picks its merge-base targets with it) and the evaluator
 * (which grades with it), so the two can never disagree about which units are over and
 * leave a ratchet-governed unit graded without its merge-base fact. Lines are graded only
 * where the kind's rule declares a `lineKey`.
 */
export function overBudgetUnits(
  kind: KnowledgeSizeKind,
  budget: KnowledgeSizeBudget,
  size: { tokens: number; lines: number },
): { tokens: boolean; lines: boolean } {
  const rule: KnowledgeSizeRule = KNOWLEDGE_SIZE_RULES[kind];
  return {
    tokens: size.tokens > budget[rule.tokenKey],
    lines: rule.lineKey !== undefined && size.lines > budget[rule.lineKey],
  };
}

const KnowledgeSchema = z.object({
  base_path: z.string().optional(),
  additional_core_conventions: z.array(z.string()).optional(),
  strategy: z.enum(KNOWLEDGE_STRATEGIES).optional(),
  token_budget: TokenBudgetSchema,
  generated_artifacts: z.array(z.string()).optional(),
  // Shape-agnostic on purpose, like `workflow.pause_at`: a mistyped ratchet must
  // fail the knowledge-size check that reads it, not every command that loads the
  // config. `collectKnowledgeSize` validates it and names the bad value.
  size_ratchet: z.unknown().optional(),
}).optional();

export const REVIEW_ROUNDS_MIN = 1;
export const REVIEW_ROUNDS_MAX = 5;
export const ReviewLimitSchema = z.number().int().min(REVIEW_ROUNDS_MIN).max(REVIEW_ROUNDS_MAX);
export const FullLensRoundsSchema = ReviewLimitSchema.default(2);

const WorkflowSchema = z
  .object({
    max_full_lens_rounds: z.unknown().optional(),
    max_verifier_confirmations: z.unknown().optional(),
    max_station_retries: z.number().optional(),
    // Shape-agnostic on purpose: a mistyped value (a bare scalar, a map) must not
    // fail the whole config; `resolvePauseAt` validates it and names the bad value.
    // Absent, it contributes no pause station; the resolver still decides per change.
    pause_at: z.unknown().optional(),
    // Shape-agnostic for the same reason; `resolveAlwaysEscalate` validates it.
    always_escalate: z.unknown().optional(),
  })
  .optional();

export type WorkflowConfig = z.infer<typeof WorkflowSchema>;

/**
 * Default maximum consecutive failures before a station recovery loop escalates
 * to human (REQ-TYPES-101).
 */
export const DEFAULT_MAX_STATION_RETRIES = 3;
export const DEFAULT_MAX_VERIFIER_CONFIRMATIONS = 1;

/** Stations a change may opt in to pausing after (`workflow.pause_at`). */
export const PAUSE_STATIONS = ['plan'] as const;
export type PauseStation = (typeof PAUSE_STATIONS)[number];

/** Per-run override of `workflow.pause_at`; set (even empty) it wins over the config. */
export const PAUSE_AT_ENV_VAR = 'PROSPEC_PAUSE_AT';

/** `PROSPEC_PAUSE_AT` value that disables pausing like the empty string — the portable
 *  form, because Windows shells unset a variable assigned an empty value. */
export const PAUSE_AT_NONE = 'none';

/** Decision categories a general delegation ("follow your recommendation") never decides
 *  (`workflow.always_escalate`); the skill judges whether a decision falls in one. Each is a
 *  workflow decision with a project-agnostic meaning: `breaking-change` takes back or narrows
 *  behavior a graduated requirement promises (a delta-spec REMOVED entry or Dropped bullet). */
export const ALWAYS_ESCALATE_CATEGORIES = ['re-scope', 'break-glass-override', 'breaking-change'] as const;
export type AlwaysEscalateCategory = (typeof ALWAYS_ESCALATE_CATEGORIES)[number];

/** Categories in force when `.prospec.yaml` omits `workflow.always_escalate`. */
export const DEFAULT_ALWAYS_ESCALATE: readonly AlwaysEscalateCategory[] = ALWAYS_ESCALATE_CATEGORIES;

export const DEFAULT_BASE_DIR = 'prospec';

/** The fixed directory names under `paths.base_dir`. */
export const SPECS_DIR = 'specs';
export const KNOWLEDGE_DIR = 'ai-knowledge';

/** A normalized project-relative path: `/`-separated segments, none empty, `.` or `..`; no `\`, NUL or drive prefix. */
export function isNormalizedProjectPath(value: string): boolean {
  return !value.includes('\\') && !value.includes('\0') && !/^[A-Za-z]:/.test(value)
    && value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

/** Why a `paths.base_dir` value is out of range, or null when it is a single directory name beside `.prospec.yaml`. */
export function baseDirIssue(value: string): string | null {
  if (isNormalizedProjectPath(value) && !value.includes('/')) return null;
  return `must be a single directory name beside .prospec.yaml (e.g. ${DEFAULT_BASE_DIR}), got ${JSON.stringify(value)} — move the artifact directory to one top-level folder and set its name here`;
}

/**
 * Why a `knowledge.base_path` value is refused, or null for the one value accepted.
 * The Knowledge directory is fixed at `{base_dir}/ai-knowledge`; the field stays
 * readable only because `init` used to write exactly that value into every config.
 */
export function knowledgeBasePathIssue(value: string, baseDir: string): string | null {
  const fixed = `${baseDir}/${KNOWLEDGE_DIR}`;
  if (value === fixed) return null;
  const quoted = JSON.stringify(fixed);
  return `is no longer configurable — the Knowledge directory is always ${quoted}, got ${JSON.stringify(value)}; move its Knowledge files into ${quoted}, delete the field, and run prospec upgrade for the steps`;
}

/** Artifact language assumed when `.prospec.yaml` has no `artifact_language`. */
export const DEFAULT_ARTIFACT_LANGUAGE = 'English';

/**
 * Whether a resolved artifact language collapses to the built-in default
 * (case-insensitive). Lives in this leaf module — its only input is the
 * constant above — so both `lib` and the `cli` formatters can reach it without
 * a cli→lib import (lib/config re-exports it for existing callers).
 */
export function isDefaultArtifactLanguage(language: string): boolean {
  return language.trim().toLowerCase() === DEFAULT_ARTIFACT_LANGUAGE.toLowerCase();
}

export const VALID_AGENTS = ['claude', 'codex', 'copilot', 'antigravity'] as const;

/** The canonical supported-agent vocabulary. */
export type ValidAgent = (typeof VALID_AGENTS)[number];

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function baseDirRuleIssue(config: unknown): string | null {
  const baseDir = isRecord(config) && isRecord(config.paths) ? config.paths.base_dir : undefined;
  return typeof baseDir === 'string' ? baseDirIssue(baseDir) : null;
}

/**
 * The base_dir the other path rules are judged against — the configured one, or the
 * default when absent — or undefined while it is itself unusable (malformed `paths`,
 * a non-string or out-of-range value). Accepts unvalidated input.
 */
export function usableBaseDir(config: unknown): string | undefined {
  if (!isRecord(config)) return undefined;
  if (config.paths === undefined) return DEFAULT_BASE_DIR;
  if (!isRecord(config.paths)) return undefined;
  const baseDir = config.paths.base_dir;
  if (baseDir === undefined) return DEFAULT_BASE_DIR;
  return typeof baseDir === 'string' && baseDirIssue(baseDir) === null ? baseDir : undefined;
}

function knowledgeRuleIssue(config: unknown): string | null {
  if (!isRecord(config) || !isRecord(config.knowledge)) return null;
  const basePath = config.knowledge.base_path;
  const baseDir = usableBaseDir(config);
  return typeof basePath === 'string' && baseDir !== undefined ? knowledgeBasePathIssue(basePath, baseDir) : null;
}

export const DRIFT_REPORT_FILENAME = 'prospec-report.json';

/** Workflow bookkeeping is the only scope exclusion; tracked generated code is input. */
export function inEvidenceScope(file: string): boolean {
  return file !== '.prospec' && !file.startsWith('.prospec/') && file !== DRIFT_REPORT_FILENAME;
}

function isBranchRef(ref: string): boolean {
  return /^refs\/(heads|remotes)\//.test(ref)
    && [...ref].every(char => char > ' ' && char !== '\x7f' && !'~^:?*[\\'.includes(char))
    && !ref.includes('..') && !ref.includes('@{') && !ref.endsWith('.')
    && ref.split('/').every(part => part && !part.startsWith('.') && !part.endsWith('.lock'));
}

const TestEvidenceConfigSchema = z.object({
  exclude_knowledge: z.boolean().optional(),
  /** The project's own command for the tests a change affects (REQ-TYPES-120).
   *  Review merge accepts its green run; implemented and verify still require
   *  the full `tech_stack.test_command`. */
  scoped_command: z.string().trim().min(1, 'test_evidence.scoped_command must be a non-empty command').optional(),
  /** Reuse of the same change's certified full run (REQ-TYPES-121), on unless `false`: a passing
   *  gate attaches a full-run reuse payload, so verify may cite it instead of re-running. */
  reuse_full_run: z.boolean().optional(),
  reuse_after_merge: z.boolean().optional(),
  scope: z.enum(['repository', 'change']).optional(),
  base: z.string().refine(isBranchRef, 'expected a full refs/heads/ or refs/remotes/ branch ref').optional(),
  dependencies: z.array(z.string().refine(file => file.trim() !== '' && isNormalizedProjectPath(file)
    && !/[*?[\]]/.test(file) && inEvidenceScope(file), 'expected a literal project-relative input file')).optional(),
}).superRefine((policy, ctx) => {
  if (policy.scope === 'change') {
    if (!policy.base) ctx.addIssue({ code: 'custom', path: ['base'], message: 'required for change scope' });
    if (policy.exclude_knowledge) ctx.addIssue({ code: 'custom', path: ['exclude_knowledge'], message: 'incompatible with change scope' });
  } else {
    for (const key of ['base', 'dependencies'] as const) {
      if (policy[key] !== undefined) ctx.addIssue({ code: 'custom', path: [key], message: 'requires change scope' });
    }
  }
});

export const ProspecConfigSchema = z
  .object({
    // The prospec version the project uses — stamped by `prospec init` and
    // refreshed by `prospec upgrade`. A legacy `version: "1.0"` reads as a stale
    // version and is bumped to the current prospec version on first upgrade.
    version: z.string().optional(),
    project: z.object({
      name: z.string({ error: 'project.name is a required field' }),
    }),
    tech_stack: TechStackSchema,
    paths: z.object({
      base_dir: z.string().optional(),
    }).optional(),
    exclude: z.array(z.string()).optional(),
    agents: z.array(z.enum(VALID_AGENTS)).optional(),
    test_evidence: TestEvidenceConfigSchema.optional(),
    knowledge: KnowledgeSchema,
    workflow: WorkflowSchema,
    artifact_language: z.string().optional(),
    trust_zone_language: z.string().optional(),
    skill_triggers: z.record(z.string(), z.array(z.string())).optional(),
    // Localized negative-scope phrases per skill — a sibling of skill_triggers with
    // the same shape; absent means the description's English boundary stands alone.
    skill_exclusions: z.record(z.string(), z.array(z.string())).optional(),
  })
  .loose()
  // `when` keeps these running while unrelated fields fail, so every path
  // violation surfaces in one pass.
  .refine((config) => baseDirRuleIssue(config) === null, {
    path: ['paths', 'base_dir'], when: () => true, error: (issue) => baseDirRuleIssue(issue.input),
  })
  .refine((config) => knowledgeRuleIssue(config) === null, {
    path: ['knowledge', 'base_path'], when: () => true, error: (issue) => knowledgeRuleIssue(issue.input),
  });

export type ProspecConfig = z.infer<typeof ProspecConfigSchema>;
export type TechStack = z.infer<typeof TechStackSchema>;
