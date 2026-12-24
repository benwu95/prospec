import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import Handlebars from 'handlebars';
import { DEFAULT_CIRCUIT_BREAKER_CONFIG, REVIEW_LIMIT_GUIDANCE, REVIEW_ROUNDS_MAX } from '../types/cascade.js';
import { DEFAULT_MAX_VERIFIER_CONFIRMATIONS, FullLensRoundsSchema } from '../types/config.js';
import { VERIFY_GRADES } from '../types/change.js';
import { REVIEW_LENSES } from '../types/review-lenses.js';
import { TemplateError } from '../types/errors.js';
import { BUNDLED_TEMPLATES } from './bundled-templates.js';
import { renderStationReferenceSlot } from './skill-reference-map.js';
import { GRADE_A_WARN_BUDGET, GRADE_C_FAIL_CEILING, GRADE_RULES, LATE_CAPTURE_ADVISORY_SCALES, VERIFY_KNOWLEDGE_SCOPE, WARNING_RESULTS, gradeAdvancesStatus } from './verify-grade.js';
import { REVIEWABLE_STATUSES } from './workflow-admission.js';

// Singleton Handlebars instance with helpers and partials registered
let initialized = false;

/**
 * Resolve the templates directory relative to a module URL.
 *
 * Uses `fileURLToPath` rather than `new URL(url).pathname`: the latter returns
 * a percent-encoded path (a space becomes `%20`) and, on Windows, a leading
 * `/C:/` drive prefix — both make `fs.existsSync` miss and break every render
 * when the install path contains a space. Exported for unit testing.
 */
export function resolveTemplatesDir(moduleUrl: string): string {
  const currentDir = path.dirname(fileURLToPath(moduleUrl));
  // From dist/lib/ or src/lib/ → src/templates/
  const srcTemplates = path.resolve(currentDir, '..', 'templates');
  if (fs.existsSync(srcTemplates)) return srcTemplates;
  // Fallback: from dist/lib/ → ../../src/templates/
  return path.resolve(currentDir, '..', '..', 'src', 'templates');
}

function getTemplatesDir(): string {
  return resolveTemplatesDir(import.meta.url);
}

/**
 * Register built-in helpers for Prospec templates.
 */
function registerHelpers(): void {
  // {{eq a b}} — equality check
  Handlebars.registerHelper('eq', (a: unknown, b: unknown) => a === b);

  // {{contains array value}} — check if array contains value
  Handlebars.registerHelper(
    'contains',
    (arr: unknown[] | undefined, value: unknown) =>
      Array.isArray(arr) && arr.includes(value),
  );

  // {{join array separator}} — join array with separator
  Handlebars.registerHelper(
    'join',
    (arr: unknown[] | undefined, sep: string) =>
      Array.isArray(arr) ? arr.join(typeof sep === 'string' ? sep : ', ') : '',
  );

  // {{stationReferences skill slot}} — the registry-owned reference map for one
  // prose site. Thin on purpose: the projection lives in lib/skill-reference-map,
  // and the result is a SafeString because the map IS markdown (links, backticks)
  // which Handlebars would otherwise escape. Reads the registry directly, so a
  // caller that renders a template without building a context still gets the map,
  // and an unknown skill or slot throws instead of rendering an empty map.
  Handlebars.registerHelper(
    'stationReferences',
    (skillName: unknown, slotId: unknown) =>
      new Handlebars.SafeString(renderStationReferenceSlot(String(skillName), String(slotId))),
  );

  Handlebars.registerHelper('reviewLenses', () => REVIEW_LENSES);
  Handlebars.registerHelper('maxVerifierConfirmations', () => DEFAULT_MAX_VERIFIER_CONFIRMATIONS);
  Handlebars.registerHelper('reviewLimits', () => ({
    ...DEFAULT_CIRCUIT_BREAKER_CONFIG,
    fullLensRounds: FullLensRoundsSchema.parse(undefined),
    ceiling: REVIEW_ROUNDS_MAX,
    guidance: REVIEW_LIMIT_GUIDANCE,
  }));
  Handlebars.registerHelper('verifyGrades', () => ({
    ...GRADE_RULES,
    knowledge_scope: VERIFY_KNOWLEDGE_SCOPE,
    late_capture_scales: LATE_CAPTURE_ADVISORY_SCALES,
    grades: VERIFY_GRADES,
    warn_budget: GRADE_A_WARN_BUDGET,
    fail_ceiling: GRADE_C_FAIL_CEILING,
    warning_results: WARNING_RESULTS,
    advancing: VERIFY_GRADES.filter(gradeAdvancesStatus),
    holding: VERIFY_GRADES.filter(grade => !gradeAdvancesStatus(grade)),
    reviewable: REVIEWABLE_STATUSES,
  }));

  // {{isoDate}} — current ISO 8601 date string
  Handlebars.registerHelper('isoDate', () => new Date().toISOString());

  // {{indent text spaces}} — indent each line
  Handlebars.registerHelper(
    'indent',
    (text: string, spaces: number) => {
      if (typeof text !== 'string') return '';
      const pad = ' '.repeat(typeof spaces === 'number' ? spaces : 2);
      return text
        .split('\n')
        .map((line) => pad + line)
        .join('\n');
    },
  );
}

/**
 * Read a template source file or throw a TemplateError.
 */
export function readTemplateSource(templatePath: string): string {
  // Normalize path to use forward slashes as keys in BUNDLED_TEMPLATES
  const key = templatePath.replace(/\\/g, '/');
  if (key in BUNDLED_TEMPLATES) {
    return BUNDLED_TEMPLATES[key]!;
  }

  const fullPath = path.join(getTemplatesDir(), templatePath);
  try {
    return fs.readFileSync(fullPath, 'utf-8');
  } catch {
    throw new TemplateError(templatePath, 'Template file not found');
  }
}

let builtinPartialsRegistered = false;

/**
 * Register prospec-owned partials shared across skill and knowledge templates.
 * Lazy — registered on first render, so commands that never render templates
 * stay decoupled from these files.
 */
function ensureBuiltinPartials(): void {
  if (builtinPartialsRegistered) return;
  Handlebars.registerPartial(
    'language-policy',
    readTemplateSource('skills/_language-policy.hbs'),
  );
  Handlebars.registerPartial(
    'knowledge-loading-rules',
    readTemplateSource('skills/_knowledge-loading-rules.hbs'),
  );
  Handlebars.registerPartial(
    'next-step-handoff',
    readTemplateSource('skills/_next-step-handoff.hbs'),
  );
  Handlebars.registerPartial(
    'output-summary-note',
    readTemplateSource('skills/_output-summary-note.hbs'),
  );
  Handlebars.registerPartial(
    'generated-notice',
    readTemplateSource('skills/_generated-notice.hbs'),
  );
  Handlebars.registerPartial(
    'cli-probe',
    readTemplateSource('skills/_cli-probe.hbs'),
  );
  Handlebars.registerPartial(
    'harness-capabilities',
    readTemplateSource('skills/_harness-capabilities.hbs'),
  );
  Handlebars.registerPartial(
    'verifier-rubric-base',
    readTemplateSource('skills/_verifier-rubric-base.hbs'),
  );
  Handlebars.registerPartial(
    'index-auto-block',
    readTemplateSource('knowledge/_index-auto-block.hbs'),
  );
  Handlebars.registerPartial('escalation-guidance', readTemplateSource('skills/_escalation-guidance.hbs'));
  Handlebars.registerPartial('premise', readTemplateSource('skills/_premise.hbs'));
  Handlebars.registerPartial('human-decision', readTemplateSource('skills/_human-decision.hbs'));
  Handlebars.registerPartial('external-research', readTemplateSource('skills/_external-research.hbs'));
  Handlebars.registerPartial('exit-gate', readTemplateSource('skills/_exit-gate.hbs'));
  builtinPartialsRegistered = true;
}

/**
 * Ensure helpers are registered (idempotent).
 */
function ensureInitialized(): void {
  if (initialized) return;
  registerHelpers();
  initialized = true;
}

/**
 * Render a template by name with the given context.
 *
 * @param templatePath - Relative path from templates dir (e.g., 'init/prospec.yaml.hbs')
 * @param context - Data to pass to the template
 * @returns Rendered string
 * @throws TemplateError if template not found or rendering fails
 */
export function renderTemplate(
  templatePath: string,
  context: Record<string, unknown>,
): string {
  ensureInitialized();
  ensureBuiltinPartials();

  const source = readTemplateSource(templatePath);

  try {
    return renderTemplateSource(source, context);
  } catch (err) {
    throw new TemplateError(
      templatePath,
      err instanceof Error ? err.message : String(err),
    );
  }
}

/** Compile options of {@link renderTemplateSource}. */
export interface RenderTemplateSourceOptions {
  /** `false` applies Handlebars' HTML escaping. Defaults to `true`, as `renderTemplate` compiles. */
  noEscape?: boolean;
}

/**
 * Render a template source string with the built-in helpers and partials.
 *
 * The entry for a caller that holds template SOURCE rather than a template path
 * — a test rendering an edited copy of a shipped template as its baseline. It
 * registers before it compiles, so the result does not depend on an earlier
 * render having happened in the process.
 *
 * @param source - Handlebars template source
 * @param context - Data to pass to the template
 * @returns Rendered string
 * @throws the Handlebars error as-is — there is no template path to name
 */
export function renderTemplateSource(
  source: string,
  context: Record<string, unknown>,
  options: RenderTemplateSourceOptions = {},
): string {
  ensureInitialized();
  ensureBuiltinPartials();
  return Handlebars.compile(source, { noEscape: options.noEscape ?? true })(context);
}

/**
 * Register a partial template by name.
 * Partials are available in all templates as {{> partialName}}.
 */
export function registerPartial(name: string, content: string): void {
  ensureInitialized();
  Handlebars.registerPartial(name, content);
}

/**
 * Register a partial from a template file.
 */
export function registerPartialFromFile(
  name: string,
  templatePath: string,
): void {
  registerPartial(name, readTemplateSource(templatePath));
}

/**
 * Register a custom Handlebars helper.
 */
export function registerHelper(
  name: string,
  fn: Handlebars.HelperDelegate,
): void {
  ensureInitialized();
  Handlebars.registerHelper(name, fn);
}
