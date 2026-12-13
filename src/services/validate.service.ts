import type { PremiseAssessment } from '../types/premise.js';
import { readPremiseAssessment } from '../lib/premise.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { gitRead } from '../lib/git-read.js';
import { isDeepStrictEqual } from 'node:util';
import { PrerequisiteError } from '../types/errors.js';
import type { ChangeMetadata } from '../types/change.js';
import type { ProspecConfig } from '../types/config.js';
import type { ValidateKind } from '../types/station.js';
import { captureFileInputs } from '../lib/fs-utils.js';
import { readConfig, resolveBasePaths } from '../lib/config.js';
import {
  validateSlug,
  validateBackfillDraft,
  validatePromoteScaffold,
  validateCandidates,
  coverageGap,
  type ValidationFinding,
  type BackfillDraftFacts,
  type CandidateMetricsFacts,
  type TrustZoneProbe,
} from '../lib/artifact-validators.js';
import { readChangeMetadata } from '../lib/change-metadata.js';
import { CANDIDATES_DIR, readCandidateFiles } from '../lib/plan-candidates.js';
import {
  buildDependencyRules,
  constitutionFallbackModuleMap,
  constitutionFallbackRules,
} from '../lib/drift-checker.js';
import { moduleAttributor } from '../lib/drift-sources.js';
import {
  listFeatureSpecs,
  loadFeatureMap,
  loadModuleMap,
  readContainedText,
  readModuleReadme,
} from '../lib/knowledge-reader.js';
import {
  validateModuleReadmeFormat,
  type ModuleReadmeFormatFacts,
} from '../lib/module-readme-format.js';
import { resolveChange } from './change-resolver.js';

export interface ValidateOptions {
  kind: ValidateKind;
  /** slug/module-readme: the name itself; backfill-draft: an explicit file path. */
  target?: string;
  /** Change providing default artifact paths (backfill/promote kinds). */
  change?: string;
  cwd?: string;
  quiet?: boolean;
}

export interface ValidateResult {
  kind: ValidateKind;
  target: string;
  ok: boolean;
  findings: ValidationFinding[];
  /** Structural facts for the subset kinds — the skill's judgment inputs. */
  facts?: PremiseAssessment | BackfillDraftFacts | ModuleReadmeFormatFacts | CandidateMetricsFacts;
}

/**
 * `prospec validate <kind>` — machine verdicts for the artifact checks the
 * skills used to narrate by hand. `slug` / `promote-scaffold` are complete
 * verdicts; `backfill-draft` reports the structural subset (sections, headers,
 * raw NC facts) and the skill applies the semantic rules (>50% denominator +
 * heuristic-WHY exemption) on top.
 */
export async function execute(options: ValidateOptions): Promise<ValidateResult> {
  const cwd = options.cwd ?? process.cwd();

  if (options.kind === 'proposal') {
    const changeName = await resolveChange(cwd, options.change ?? options.target, options.quiet, 'Which change owns the proposal?');
    const assessment = readPremiseAssessment(path.join(cwd, '.prospec', 'changes', changeName), cwd).assessment;
    return {
      kind: 'proposal', target: changeName, ok: assessment.state !== 'blocked', facts: assessment,
      findings: [
        ...assessment.findings.map((message): ValidationFinding => ({ level: assessment.state === 'blocked' ? 'FAIL' : 'INFO', message })),
        ...(assessment.remedy ? [{ level: 'INFO' as const, message: assessment.remedy }] : []),
        { level: 'INFO', message: assessment.limitation },
      ],
    };
  }

  if (options.kind === 'slug') {
    if (!options.target) {
      throw new PrerequisiteError(
        'validate slug needs the candidate name as its argument',
        'Example: `prospec validate slug user-profile`',
      );
    }
    const verdict = validateSlug(options.target);
    return { kind: 'slug', target: options.target, ...verdict };
  }

  if (options.kind === 'module-readme') {
    if (!options.target) {
      throw new PrerequisiteError(
        'validate module-readme needs the module name as its argument',
        'Example: `prospec validate module-readme services`',
      );
    }
    const config = await readConfig(cwd);
    const { knowledgePath } = resolveBasePaths(config, cwd);
    const readme = readModuleReadme(knowledgePath, options.target);
    const convention = readContainedText(
      path.join(knowledgePath, '_module-readme-conventions.md'),
      knowledgePath,
    );
    if (readme === null || convention === null) {
      const missing = [
        ...(readme === null ? ['Module README'] : []),
        ...(convention === null ? ['Module README convention'] : []),
      ];
      return {
        kind: 'module-readme',
        target: options.target,
        ok: false,
        findings: [{
          level: 'FAIL',
          message: `${missing.join(' and ')} not found inside the knowledge root`,
        }],
      };
    }
    const report = validateModuleReadmeFormat({
      module: options.target,
      readme,
      convention,
    });
    return { kind: 'module-readme', target: options.target, ...report };
  }

  if (options.kind === 'promote-scaffold') {
    const changeName = await resolveChange(
      cwd,
      options.change ?? options.target,
      options.quiet,
      'Which change is the promotion scaffold?',
    );
    const changeDir = path.join(cwd, '.prospec', 'changes', changeName);
    let metadata: ChangeMetadata | undefined;
    try {
      metadata = readChangeMetadata(path.join(changeDir, 'metadata.yaml'), changeName).metadata;
    } catch {
      metadata = undefined;
    }
    const { verdict } = await capturePromoteScaffold(cwd, changeDir, metadata);
    return { kind: 'promote-scaffold', target: changeName, ...verdict };
  }

  if (options.kind === 'candidates') {
    const changeName = await resolveChange(
      cwd,
      options.change ?? options.target,
      options.quiet,
      'Which change\'s plan candidates should be validated?',
    );
    const changeDir = path.join(cwd, '.prospec', 'changes', changeName);
    const config = await readConfig(cwd);
    const moduleMap = loadModuleMap(resolveBasePaths(config, cwd).knowledgePath, cwd);
    const report = validateCandidates({
      ...readCandidateFiles(changeDir),
      // Same rule source as the dependency-direction check; the attributor is the
      // shared path → module owner, never a second matcher.
      rules: moduleMap === null ? constitutionFallbackRules() : buildDependencyRules(moduleMap),
      attribute: moduleAttributor(moduleMap ?? constitutionFallbackModuleMap()),
    });
    return {
      kind: 'candidates',
      target: path.join('.prospec', 'changes', changeName, CANDIDATES_DIR),
      ...report,
    };
  }

  // backfill-draft: explicit path, or the change's default artifact.
  const defaultFile = 'backfill-draft.md';
  let targetPath = options.target;
  if (!targetPath) {
    const changeName = await resolveChange(
      cwd,
      options.change,
      options.quiet,
      `Which change's ${defaultFile} should be validated?`,
    );
    targetPath = path.join('.prospec', 'changes', changeName, defaultFile);
  }
  const absolute = path.isAbsolute(targetPath) ? targetPath : path.join(cwd, targetPath);
  if (!fs.existsSync(absolute)) {
    throw new PrerequisiteError(
      `${options.kind} target not found: ${targetPath}`,
      'Pass the artifact path explicitly, or name the change that owns it via --change',
    );
  }
  const content = fs.readFileSync(absolute, 'utf-8');
  const report = validateBackfillDraft(content);
  // WHAT-layer coverage scoping: features the map declares but no Feature
  // Spec covers yet. Both sets are machine-available, so the set difference
  // is the CLI's; which gap to backfill next stays the skill's call.
  const findings = [...report.findings, ...(await collectCoverageGapFindings(cwd))];
  return {
    kind: options.kind,
    target: targetPath,
    ok: report.ok,
    findings,
    facts: report.facts,
  };
}

/** `feature-map features − specs/features/*.md` — an INFO signal, never a FAIL. */
async function collectCoverageGapFindings(cwd: string): Promise<ValidationFinding[]> {
  let knowledgePath: string;
  let specsPath: string;
  try {
    const config = await readConfig(cwd);
    const paths = resolveBasePaths(config, cwd);
    knowledgePath = paths.knowledgePath;
    specsPath = paths.specsPath;
  } catch {
    return [];
  }
  let featureMap;
  try {
    featureMap = loadFeatureMap(knowledgePath);
  } catch (err) {
    return [
      {
        level: 'INFO',
        message: `coverage scoping unavailable: ${err instanceof Error ? err.message : String(err)}`,
      },
    ];
  }
  if (featureMap === null) return [];
  const gap = coverageGap(
    featureMap.features.map((f) => f.feature),
    listFeatureSpecs(path.join(specsPath, 'features')),
  );
  return [
    {
      level: 'INFO',
      message:
        gap.length === 0
          ? 'coverage scoping: every feature-map feature has a Feature Spec'
          : `coverage scoping: ${gap.length} feature-map feature(s) without a Feature Spec — ${gap.join(', ')}`,
    },
  ];
}

export async function capturePromoteScaffold(
  cwd: string,
  changeDir: string,
  metadata?: ChangeMetadata,
  config?: ProspecConfig,
) {
  const inputs = captureFileInputs({
    draft: path.join(changeDir, 'backfill-draft.md'),
    proposal: path.join(changeDir, 'proposal.md'),
    delta: path.join(changeDir, 'delta-spec.md'),
    plan: path.join(changeDir, 'plan.md'),
    tasks: path.join(changeDir, 'tasks.md'),
  });
  const probe = await trustZoneProbe(cwd, config);
  const initial = probe();
  const verdict = validatePromoteScaffold({
    slug: path.basename(changeDir),
    hasBackfillDraft: inputs.values.draft != null,
    hasProposal: inputs.values.proposal != null,
    hasDeltaSpec: inputs.values.delta != null,
    hasPlan: inputs.values.plan != null,
    hasTasks: inputs.values.tasks != null,
    metadata: metadata && { scale: metadata.scale, status: metadata.status, relatedModules: metadata.related_modules },
    trustZoneProbe: initial,
  });
  return {
    verdict,
    probed: 'dirty' in initial,
    recheck: () => inputs.recheck() && isDeepStrictEqual(probe(), initial),
  };
}

/**
 * Uncommitted paths under `specs/features/` (the trust zone promotion must
 * never write). A probe that cannot run (unreadable config, git failure —
 * a held index.lock, dubious ownership, git absent) is reported as
 * `unavailable` with its reason, never as an empty dirty list: "could not
 * check" must not silently pass the promote-scaffold trust-zone gate.
 */
async function trustZoneProbe(cwd: string, config?: ProspecConfig): Promise<() => TrustZoneProbe> {
  let specsPath: string;
  try {
    specsPath = resolveBasePaths(config ?? await readConfig(cwd), cwd).specsPath;
  } catch (err) {
    return () => ({ unavailable: `config unreadable: ${err instanceof Error ? err.message : String(err)}` });
  }
  return () => collectTrustZoneProbe(cwd, specsPath);
}

function collectTrustZoneProbe(cwd: string, specsPath: string): TrustZoneProbe {
  const featuresDir = path.join(specsPath, 'features');
  const rel = path.relative(cwd, featuresDir).split(path.sep).join('/');
  try {
    const out = gitRead(cwd, 'status', [
      '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none', '--no-renames', '--', `:(literal)${rel}`,
    ]);
    return {
      dirty: out
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0)
        .map((l) => l.replace(/^\S+\s+/, '')),
    };
  } catch (err) {
    return { unavailable: `git status failed: ${err instanceof Error ? err.message : String(err)}` };
  }
}
