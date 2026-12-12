import { requirePremise } from '../lib/premise.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PrerequisiteError } from '../types/errors.js';
import { atomicWrite } from '../lib/fs-utils.js';
import { renderTemplate } from '../lib/template.js';
import { captureChangeMetadata, writeChangeMetadataDoc } from '../lib/change-metadata.js';
import { forbiddenArtifacts } from '../types/change.js';
import { captureWorkflowConfig, prepareTransition } from './workflow-transition.js';
import { resolveChange } from './change-resolver.js';

/** What this station writes — the set the scale contract is checked against. */
const PLAN_STATION_PRODUCTS = ['plan.md', 'delta-spec.md'] as const;

export interface ChangePlanOptions {
  change?: string;
  quiet?: boolean;
  /** Overwrite existing plan.md/delta-spec.md instead of refusing. */
  force?: boolean;
  cwd?: string;
}

export interface ChangePlanResult {
  changeName: string;
  changeDir: string;
  createdFiles: string[];
  relatedModules: string[];
  legacyBaseline?: boolean;
  premise?: import('../types/premise.js').PremiseAssessment;
}

/**
 * Execute the change plan workflow:
 *
 * 1. Resolve which change to work on (auto-detect / prompt / --change)
 * 2. Read metadata and refuse the scales whose contract forbids a plan
 * 3. Read proposal.md to validate prerequisite
 * 4. Render plan.md and delta-spec.md templates
 * 5. Update metadata.yaml status to 'plan'
 */
export async function execute(options: ChangePlanOptions): Promise<ChangePlanResult> {
  const cwd = options.cwd ?? process.cwd();

  // 1. Read config (validates .prospec.yaml exists)
  const settings = captureWorkflowConfig(cwd);

  // 2. Resolve change name
  const changeName = await resolveChange(
    cwd,
    options.change,
    options.quiet,
    'Select the change to generate a plan for:',
  );

  const changeDir = path.join(cwd, '.prospec', 'changes', changeName);

  // 3. Read metadata ONCE — validated at the boundary, and the Document keeps
  // comments/field order intact for the status write below. It comes first
  // because the scale it carries decides whether this station applies at all.
  const premise = requirePremise(changeDir, cwd);
  const metadataPath = path.join(changeDir, 'metadata.yaml');
  const meta = captureChangeMetadata(metadataPath, changeName);
  const relatedModules = meta.metadata.related_modules ?? [];
  const scale = meta.metadata.scale;

  // 3a. A scale whose contract forbids either of THIS station's products closes
  // it: producing them would be the hollow artifact the light scales exist to
  // avoid. Keyed on the station's own outputs, not on a scale name, so a future
  // registry row is honoured without editing this branch. `--force` overwrites a
  // file, it does not override the contract.
  const forbidden = forbiddenArtifacts(scale);
  const blockedProducts = PLAN_STATION_PRODUCTS.filter((a) => forbidden.includes(a));
  if (blockedProducts.length > 0) {
    throw new PrerequisiteError(
      `${blockedProducts.join('/')} must not exist under \`scale: ${scale}\` — this station does not apply to it`,
      // A scale with no task list either has no forward planning station at all;
      // sending it to `change tasks` would just bounce off that station's gate.
      forbidden.includes('tasks.md')
        ? 'Formalize the reviewed draft with `prospec-promote-backfill`; a plan.md would fail `prospec validate promote-scaffold`'
        : 'Run `prospec change tasks` — a quick change decomposes straight from proposal.md (`story → tasks`)',
    );
  }

  const { advancing, legacyBaseline, recheck } = prepareTransition(changeDir, 'plan', meta, premise, settings);

  // 3c. Refuse to clobber existing plan artifacts (which may carry hand/AI edits)
  // unless --force. Re-running the scaffold otherwise silently overwrites them.
  const planPath = path.join(changeDir, 'plan.md');
  const deltaSpecPath = path.join(changeDir, 'delta-spec.md');
  if (!options.force && (fs.existsSync(planPath) || fs.existsSync(deltaSpecPath))) {
    throw new PrerequisiteError(
      `plan.md/delta-spec.md already exist in .prospec/changes/${changeName}/`,
      'Re-run with --force to regenerate and overwrite the existing plan',
    );
  }

  // 5. Build template context
  const templateContext = {
    change_name: changeName,
    related_modules: relatedModules.length > 0
      ? relatedModules.map((name) => ({ name }))
      : undefined,
  };

  const createdFiles: string[] = [];

  // 6. Render plan.md
  const planContent = renderTemplate('change/plan.md.hbs', templateContext);
  recheck();
  await atomicWrite(planPath, planContent, { beforeRename: recheck });
  createdFiles.push(`.prospec/changes/${changeName}/plan.md`);

  // 7. Render delta-spec.md
  const deltaSpecContent = renderTemplate('change/delta-spec.md.hbs', templateContext);
  await atomicWrite(deltaSpecPath, deltaSpecContent, { beforeRename: recheck });
  createdFiles.push(`.prospec/changes/${changeName}/delta-spec.md`);

  // 8. Advance status to 'plan' forward-only, preserving metadata comments.
  // A --force regenerate on an already-advanced change must not regress status.
  if (advancing) {
    meta.doc.set('status', 'plan');
    await writeChangeMetadataDoc(metadataPath, meta.doc, changeName, { beforeCommit: recheck });
  }

  return {
    changeName,
    changeDir,
    createdFiles,
    relatedModules,
    legacyBaseline: legacyBaseline || undefined,
    premise: premise.assessment,
  };
}
