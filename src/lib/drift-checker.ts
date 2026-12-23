import { recognizedEvidenceScope } from '../types/evidence-scope.js';
import { isProvenanceAudited, EVIDENCE_SCOPE, TEST_EVIDENCE_SCOPE, CHANGE_EVIDENCE_SCOPE, TestPolicySchema, FULL_RUN_REUSE_POLICY, type TestEvidenceIdentity, type TestEvidenceReuse } from '../types/change.js';
import { DEFAULT_TEST_EVIDENCE_POLICY, type TestEvidenceDecision, type TestEvidenceFacts, type TestEvidencePolicy } from '../types/station.js';
import { assessDrops } from './landing-fidelity.js';
import { KNOWLEDGE_SIZE_RULES, overBudgetUnits, type KnowledgeSizeBudget, type KnowledgeSizeRule } from '../types/config.js';
import {
  DRIFT_CHECK_IDS,
  DRIFT_REPORT_FILENAME,
  DRIFT_REPORT_VERSION,
  DriftReportSchema,
  type DriftCheckId,
  type DriftCheckResult,
  type ConstitutionInventory,
  type ConstitutionRuleEntry,
  type DriftFinding,
  type DriftReport,
  type KnowledgeFreshness,
  type KnowledgeHealth,
  type KnowledgeSizeFinding,
  type KnowledgeSizeRatchetCause,
} from '../types/drift-report.js';
import { DriftReportInvalid } from '../types/errors.js';
import type { ModuleMap } from '../types/module-map.js';
import type {
  ArtifactLanguageSource,
  ConstitutionRuleSource,
  FeatureMapGovernanceSource,
  GitTimestampSource,
  ModuleTimestamps,
  ImportEdgeSource,
  KnowledgeSizeItem,
  KnowledgeSizeSource,
  LinkSource,
  McpReadmeCountSource,
  MetadataCompletenessSource,
  ReqDefinitionIndex,
  ReqIdUniquenessSource,
  ReqReference,
  ReviewProvenanceSource,
  DeltaSpecProvenanceSource,
  DeltaSpecLandingFidelitySource,
  SpecCounterSource,
  TaskSource,
  TestProvenanceSource,
  TestProvenanceChange,
  BudgetOverrideSource,
  UnsupportedModulePathSource,
  CanonicalDocDriftSource,
  LanguagePolicyDriftSource,
  SkillReferenceMapSource,
} from './drift-sources.js';
import { STATION_REFERENCES } from '../types/skill.js';
import { renderStationReferenceSlot } from './skill-reference-map.js';
import {
  carriesTextAt,
  citedReferences,
  citesReferenceAt,
  parseSkillReferenceProse,
} from './skill-reference-prose.js';
import { TOKEN_ESTIMATOR_LABEL } from './token-accounting.js';
import { isCurrentDigestFormat } from './source-digest.js';
import { SEEDED_CONSTITUTION_RULE_NAMES } from './constitution-rules.js';
import { declaresEveryStation, isUndeclaredStations } from './constitution-slice.js';
import { SDD_STATIONS } from '../types/status.js';

/**
 * Drift evaluators — zero-LLM pure functions over collector data
 * (REQ-LIB-014..016). No I/O happens here: identical inputs produce an
 * identical report, which is what makes `prospec check` a regression-safe
 * CI gate.
 */

export interface DependencyRules {
  /** module → modules it may import (self-imports are never edges). */
  allowed: ReadonlyMap<string, ReadonlySet<string>>;
  source: 'module-map' | 'constitution-fallback';
}

/** Appended where review/test evidence is refused on two provable, unequal input digests. */
export const INDEX_INPUTS_HINT =
  "evidence members come from the git index and content from the working tree; inspect changes with `git status --porcelain --untracked-files=all` (inside a submodule for its own files); use `git add` for intended new files before recording evidence; working-tree edits and deletions of indexed files require no staging";
const INDEX_INPUTS_HINT_CLAUSE = `; ${INDEX_INPUTS_HINT}`;

/** The hint clause a refusal reason appends, or '' when the compared digests are not both provable and different. */
export function indexInputsHint(inputsMoved: boolean): string {
  return inputsMoved ? INDEX_INPUTS_HINT_CLAUSE : '';
}

/** Drops the hint clause, so a refusal joining several reasons can state it once. */
export function withoutIndexInputsHint(text: string): string {
  return text.replaceAll(INDEX_INPUTS_HINT_CLAUSE, '');
}

/** Constitution-declared layering used when a project has no module-map.yaml. */
export const CONSTITUTION_LAYERS = ['cli', 'services', 'lib', 'types'] as const;

export interface DriftCheckInputs {
  reqDefinitions: ReqDefinitionIndex;
  reqIdUniqueness: ReqIdUniquenessSource;
  reqReferences: ReqReference[];
  links: LinkSource;
  importEdges: ImportEdgeSource;
  dependencyRules: DependencyRules;
  timestamps: GitTimestampSource;
  tasks: TaskSource;
  featureMapGovernance: FeatureMapGovernanceSource;
  mcpReadmeCounts: McpReadmeCountSource;
  reviewProvenance: ReviewProvenanceSource;
  deltaSpecProvenance: DeltaSpecProvenanceSource;
  deltaSpecLandingFidelity: DeltaSpecLandingFidelitySource;
  metadataCompleteness: MetadataCompletenessSource;
  knowledgeSize: KnowledgeSizeSource;
  budgetOverrides: BudgetOverrideSource;
  unsupportedModulePaths: UnsupportedModulePathSource;
  testProvenance: TestProvenanceSource;
  constitutionRules: ConstitutionRuleSource;
  artifactLanguage: ArtifactLanguageSource;
  specCounters: SpecCounterSource;
  canonicalDocDrift: CanonicalDocDriftSource;
  skillReferenceMap: SkillReferenceMapSource;
  languagePolicyDrift: LanguagePolicyDriftSource;
  generatedAt: string;
}

interface CheckOutcome {
  result: DriftCheckResult;
  findings: DriftFinding[];
  knowledgeHealth?: KnowledgeHealth;
  constitution?: ConstitutionInventory;
  testEvidence?: Record<string, TestEvidenceReuse>;
}

/** Derive allowed-import rules from module-map depends_on declarations. */
export function buildDependencyRules(moduleMap: ModuleMap): DependencyRules {
  const allowed = new Map<string, ReadonlySet<string>>();
  for (const entry of moduleMap.modules) {
    allowed.set(entry.name, new Set(entry.relationships?.depends_on ?? []));
  }
  return { allowed, source: 'module-map' };
}

/** Fallback module map from the Constitution layering — each layer may import all lower layers. */
export function constitutionFallbackModuleMap(): ModuleMap {
  return {
    modules: CONSTITUTION_LAYERS.map((name, i) => ({
      name,
      paths: [`src/${name}`],
      keywords: [],
      relationships: { depends_on: CONSTITUTION_LAYERS.slice(i + 1) },
    })),
  };
}

export function constitutionFallbackRules(): DependencyRules {
  return { ...buildDependencyRules(constitutionFallbackModuleMap()), source: 'constitution-fallback' };
}

export function evaluateReqReferences(
  defs: ReqDefinitionIndex,
  refs: ReqReference[],
): CheckOutcome {
  if (!defs.available) {
    return skipped('req-references', defs.reason ?? 'source unavailable');
  }
  const defined = new Set([...defs.ids, ...(defs.retired ?? [])]);
  const findings: DriftFinding[] = refs
    .filter((r) => !defined.has(r.id))
    .map((r) => ({
      check: 'req-references' as const,
      severity: 'fail' as const,
      source_path: r.source_path,
      line: r.line,
      detail: `dangling reference: ${r.id} is not defined in any feature spec`,
    }));
  return outcome('req-references', findings);
}

export function evaluateReqIdUniqueness(src: ReqIdUniquenessSource): CheckOutcome {
  if (!src.available) {
    return skipped('req-id-uniqueness', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  for (const [id, defs] of src.definitions) {
    // A REQ id must be defined exactly once. Two or more definition sites is a
    // collision — cross-feature (the common case) or a duplicate within one
    // feature's main + slice; either breaks the id as a stable requirement key.
    if (defs.length < 2) continue;
    const where = defs.map((d) => `${d.source_path}:${d.line} (${d.feature})`).join(', ');
    // One finding per definition site, so every location is anchored; the detail
    // names all sites (with their feature) so a reader sees the full collision
    // from any one of them.
    for (const d of defs) {
      findings.push({
        check: 'req-id-uniqueness' as const,
        severity: 'fail' as const,
        source_path: d.source_path,
        line: d.line,
        detail: `duplicate REQ id: ${id} is defined in ${defs.length} places (${where})`,
      });
    }
  }
  return outcome('req-id-uniqueness', findings);
}

export function evaluateFilePaths(links: LinkSource): CheckOutcome {
  if (!links.available) {
    return skipped('file-paths', links.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = links.links
    .filter((l) => !l.exists)
    .map((l) => ({
      check: 'file-paths' as const,
      severity: 'fail' as const,
      source_path: l.source_path,
      line: l.line,
      detail: `broken link: ${l.raw_target} → ${l.resolved_path} does not exist`,
    }));
  return outcome('file-paths', findings);
}

export function evaluateImportDirection(
  edges: ImportEdgeSource,
  rules: DependencyRules,
): CheckOutcome {
  if (!edges.available) {
    return skipped('import-direction', edges.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = edges.edges
    .filter((e) => !(rules.allowed.get(e.from_module)?.has(e.to_module) ?? false))
    .map((e) => ({
      check: 'import-direction' as const,
      severity: 'fail' as const,
      source_path: e.from_path,
      line: e.line,
      detail:
        `illegal import: ${e.from_module} → ${e.to_module} (${e.specifier}) — ` +
        `${e.from_module} does not declare ${e.to_module} in depends_on (${rules.source})`,
    }));
  return outcome('import-direction', findings);
}

/**
 * The one freshness verdict (REQ-LIB-015, REQ-TYPES-073) that knowledge-health, the
 * Knowledge sync gate and the MCP health resource share, decided in this precedence:
 * no README or no parsable `last_verified` → `unverified`; no `source_digest` of the
 * current version → `no-digest`; no computable current digest → `unavailable`; else
 * the digests match or not. Commit times never enter it.
 */
export function moduleFreshness(m: ModuleTimestamps): KnowledgeFreshness {
  const recorded = m.source.recorded === null ? {} : { recorded_digest: m.source.recorded };
  const current = m.source.current === null ? {} : { current_digest: m.source.current };
  if (!m.readme_exists || m.last_verified === null || isNaN(Date.parse(m.last_verified))) {
    return { basis: 'unverified', ...recorded, ...current };
  }
  if (!isCurrentDigestFormat(m.source.recorded)) return { basis: 'no-digest', ...recorded, ...current };
  if (m.source.current === null) {
    return { basis: 'unavailable', ...recorded, ...(m.source.reason === undefined ? {} : { reason: m.source.reason }) };
  }
  return { basis: m.source.current === m.source.recorded ? 'digest-match' : 'digest-mismatch', ...recorded, ...current };
}

const restamp = (name: string): string => `confirm its README, then run \`prospec knowledge verify ${name}\``;

function staleDetail(m: ModuleTimestamps, freshness: KnowledgeFreshness): string {
  const head = `stale knowledge: module "${m.name}"`;
  switch (freshness.basis) {
    case 'unverified':
      return `${head} has no parsable last_verified — ${restamp(m.name)}`;
    case 'no-digest':
      return `${head} has no source_digest of the current version — ${restamp(m.name)}`;
    case 'unavailable':
      return `${head} source digest cannot be computed: ${freshness.reason ?? 'unknown reason'}`;
    default:
      return `${head} source changed since it was verified at ${m.last_verified} — update its knowledge, then ${restamp(m.name)}`;
  }
}

/** Staleness is permanently WARN-class — it must never fail a build (REQ-LIB-015). */
export function evaluateKnowledgeHealth(timestamps: GitTimestampSource): CheckOutcome {
  if (!timestamps.available) {
    return skipped('knowledge-health', timestamps.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  const healthModules: KnowledgeHealth['modules'] = [];
  for (const m of timestamps.modules) {
    const freshness = moduleFreshness(m);
    const stale = freshness.basis !== 'digest-match';
    healthModules.push({
      name: m.name,
      last_src_commit: m.last_src_commit,
      last_readme_commit: m.last_readme_commit,
      ...(m.last_sub_module_commit === null
        ? {}
        : { last_sub_module_commit: m.last_sub_module_commit }),
      stale,
      ...(m.last_verified === null ? {} : { last_verified: m.last_verified }),
      freshness,
    });
    if (!m.readme_exists) {
      findings.push({
        check: 'knowledge-health',
        severity: 'warn',
        source_path: m.readme_path,
        detail: `coverage gap: module "${m.name}" has no README`,
      });
    } else if (stale) {
      findings.push({
        check: 'knowledge-health',
        severity: 'warn',
        source_path: m.readme_path,
        detail: staleDetail(m, freshness),
      });
    }
  }
  const documented = timestamps.modules.filter((m) => m.readme_exists).length;
  return {
    ...outcome('knowledge-health', findings),
    knowledgeHealth: {
      modules: healthModules,
      coverage: { documented, total: timestamps.modules.length },
    },
  };
}

/** Completion counts code tasks only — unchecked [M]/[V] never fail (REQ-LIB-016). */
export function evaluateTaskCompletion(tasks: TaskSource): CheckOutcome {
  if (!tasks.available) {
    return skipped('task-completion', tasks.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  for (const change of tasks.changes) {
    for (const t of change.tasks) {
      if (t.kind === 'code' && !t.checked) {
        findings.push({
          check: 'task-completion',
          severity: 'fail',
          source_path: change.tasks_path,
          line: t.line,
          detail: `unchecked code task in change "${change.name}": ${t.text}`,
        });
      }
    }
  }
  return outcome('task-completion', findings, tasks.changes.map((c) => c.name));
}

/**
 * REQ-prefix legality lint — every REQ prefix in a feature spec must be a
 * module-map module or a feature-map-declared req_prefix. Permanently WARN-class
 * (a naming-consistency lint, not feature↔module ground truth); its detection
 * ceiling is human curation completeness. Skips entirely when feature-map.yaml
 * is absent. One finding per distinct illegal prefix, at its first occurrence.
 */
export function evaluateDanglingPrefix(src: FeatureMapGovernanceSource): CheckOutcome {
  if (!src.available) {
    return skipped('dangling-prefix', src.reason ?? 'source unavailable');
  }
  const moduleSet = new Set(src.moduleNames.map((m) => m.toLowerCase()));
  // REQ prefixes are canonically uppercase; normalize declared req_prefixes so a
  // curator's lowercase `req_prefixes: [dom]` does not spuriously flag REQ-DOM-*.
  const declared = new Set<string>();
  for (const f of src.featureMap.features) for (const p of f.req_prefixes ?? []) declared.add(p.toUpperCase());
  const flagged = new Set<string>();
  const findings: DriftFinding[] = [];
  for (const spec of src.specs) {
    for (const r of spec.reqs) {
      if (flagged.has(r.prefix)) continue;
      if (moduleSet.has(r.prefix.toLowerCase()) || declared.has(r.prefix.toUpperCase())) continue;
      flagged.add(r.prefix);
      findings.push({
        check: 'dangling-prefix',
        severity: 'warn',
        source_path: spec.source_path,
        line: r.line,
        detail:
          `dangling REQ prefix: "${r.prefix}" (e.g. ${r.id}) is neither a module-map module ` +
          `nor a feature-map req_prefix — declare it in feature-map.yaml or fix the typo`,
      });
    }
  }
  return outcome('dangling-prefix', findings);
}

/**
 * Self-validating feature→module edge — every module-prefix REQ a feature spec
 * owns implies its module is in that feature's feature-map `modules`. The RHS is
 * self-evident (no human curation), so a violation is an objective error and
 * FAIL-class. Skips when feature-map.yaml is absent; a feature spec with no
 * feature-map entry is skipped (dangling-prefix still covers its prefixes).
 */
export function evaluateFeatureModules(src: FeatureMapGovernanceSource): CheckOutcome {
  if (!src.available) {
    return skipped('feature-modules', src.reason ?? 'source unavailable');
  }
  const moduleSet = new Set(src.moduleNames.map((m) => m.toLowerCase()));
  const declaredByFeature = new Map<string, ReadonlySet<string>>();
  for (const f of src.featureMap.features) {
    declaredByFeature.set(f.feature, new Set(f.modules.map((m) => m.toLowerCase())));
  }
  const flagged = new Set<string>();
  const findings: DriftFinding[] = [];
  for (const spec of src.specs) {
    const declared = declaredByFeature.get(spec.feature);
    if (declared === undefined) continue;
    for (const r of spec.reqs) {
      const module = r.prefix.toLowerCase();
      if (!moduleSet.has(module) || declared.has(module)) continue;
      const key = `${spec.feature}|${module}`;
      if (flagged.has(key)) continue;
      flagged.add(key);
      findings.push({
        check: 'feature-modules',
        severity: 'fail',
        source_path: spec.source_path,
        line: r.line,
        detail:
          `feature "${spec.feature}" owns ${r.id} (module-prefix "${r.prefix}") but its ` +
          `feature-map modules do not list "${module}" — add "${module}" to feature-map.yaml`,
      });
    }
  }
  return outcome('feature-modules', findings);
}

/**
 * MCP README declared counts must match the code they name — drift is WARN-class
 * (REQ-LIB-020). Mechanizes the count-accuracy gap the other checks leave to
 * human review; whitelist-bounded in the collector to the MCP registration
 * pattern, so unmatched prose never reaches here. Skips when module-map is absent
 * (no module boundaries). The `mcp-` id keeps the scope honest — root-README
 * badges/inventory counts are deliberately out of scope.
 */
export function evaluateMcpReadmeCounts(src: McpReadmeCountSource): CheckOutcome {
  if (!src.available) {
    return skipped('mcp-readme-counts', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = src.claims
    .filter((c) => c.claimed !== c.actual)
    .map((c) => ({
      check: 'mcp-readme-counts' as const,
      severity: 'warn' as const,
      source_path: c.readme_path,
      line: c.line,
      detail:
        `count drift: README claims ${c.claimed} ${c.noun} for ${c.source_path} ` +
        `but the code has ${c.actual}`,
    }));
  return outcome('mcp-readme-counts', findings);
}

/**
 * Spec counters — a feature spec's frontmatter `story_count`/`req_count` against
 * the body it describes (REQ-LIB-042). WARN-class: `archive finalize` normally
 * rewrites the value on the next archive, so this is a visibility signal for the
 * window in between — except where that recount REFUSES (a declared counter the
 * body would zero), and there the warn is the durable signal that a human must
 * converge the spec. The counts arrive already derived by `readSpecCounters`, the
 * writer's own function — this evaluator only compares.
 *
 * A counter the frontmatter never declares is out of scope (`null`), not a
 * finding: adding it is the writer's job, and reporting it here would red every
 * project whose specs predate the counters.
 */
export function evaluateSpecCounters(src: SpecCounterSource): CheckOutcome {
  if (!src.available) {
    return skipped('spec-counters', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  for (const spec of src.specs) {
    for (const field of ['story_count', 'req_count'] as const) {
      const declared = spec.declared[field];
      if (declared === null || declared === spec.actual[field]) continue;
      findings.push({
        check: 'spec-counters' as const,
        severity: 'warn' as const,
        source_path: spec.source_path,
        detail:
          `counter drift: frontmatter declares ${field} ${declared} ` +
          `but the body holds ${spec.actual[field]}`,
      });
    }
  }
  return outcome('spec-counters', findings);
}

/**
 * Review provenance — an audited, non-backfill change must carry a review
 * baseline whose digest still matches the current code (REQ-LIB-024). Absent →
 * fail (review never ran); mismatch → fail (code changed since review, re-review
 * needed). FAIL-class: this is the machine gate that makes review non-skippable
 * before verify. The audited statuses come from `PROVENANCE_AUDITED_STATUSES`:
 * `implemented` AND `verified`, so the window between verify and archive is
 * covered — grade S/A ends neither the audit nor the need to re-review. Earlier
 * statuses are exempt (review is not yet due) and `archived` is unreachable
 * rather than forgiven: its bundle has left `.prospec/changes/`, so the collector
 * never enumerates it. Backfill is exempt only when proven by
 * `backfill-draft.md` (`scale` alone is hand-editable, #103); an unavailable
 * source (not git / no changes dir / no digest) skips.
 *
 * Evidence binds the repository snapshot or the selected change inputs:
 * staging, committing or amending equivalent content leaves the baseline intact,
 * so the verify S/A feature commit itself stales nothing. A stale red here means
 * an input changed after the record (an absent, legacy or unprovable baseline is
 * red on its own terms, as its detail says); the remedy is the PB-016 order:
 * finish every content change, re-record both baselines, then commit and archive.
 *
 * Change scope uses the target capture in place of the shared digest.
 */
export function evaluateReviewProvenance(src: ReviewProvenanceSource): CheckOutcome {
  if (!src.available) {
    return skipped('review-provenance', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  for (const c of src.changes) {
    if (!isProvenanceAudited(c.status)) continue;
    // Draft-gated like test-provenance (issue #103): `scale` is hand-editable, so
    // only a proven backfill (backfill-draft.md present) skips the review gate.
    if (c.scale === 'backfill' && c.backfill_draft_present) continue;
    const digest = c.scoped ? c.scoped.digest : src.current_digest;
    if (c.scoped && digest === null) {
      findings.push({ check: 'review-provenance', severity: 'fail', source_path: c.source_path,
        detail: `unprovable review scope for change "${c.name}": ${c.scoped.reason ?? 'change inputs unavailable'}`,
      });
    } else if (c.recorded_digest === null) {
      findings.push({
        check: 'review-provenance',
        severity: 'fail',
        source_path: c.source_path,
        detail:
          `no review recorded for change "${c.name}" — run prospec-review before prospec-verify`,
      });
    } else if (!c.version_supported || c.scope_changed || digest === null || c.recorded_digest !== digest) {
      findings.push({ check: 'review-provenance', severity: 'fail', source_path: c.source_path,
        ...(c.version_supported && digest !== null ? { evidence_stale: true } : {}),
        detail: c.scoped && !c.version_supported
          ? `incompatible review evidence for change "${c.name}" — re-run prospec-review`
          : !c.version_supported
          ? `legacy or unknown review evidence for change "${c.name}" — complete one valid re-review; re-run prospec-review`
          : `stale review for change "${c.name}": code changed since the recorded review or current inputs are unprovable${indexInputsHint(digest !== null && c.recorded_digest !== digest)} — re-run prospec-review`,
      });
    }
  }
  return outcome('review-provenance', findings, src.changes.map((c) => c.name));
}

/**
 * Delta-spec provenance — an audited change must carry a delta-spec baseline whose
 * fingerprint still matches its `delta-spec.md` (REQ-LIB-045). FAIL-class, and the
 * one gate aimed at the artifact rather than the code: `computeChangeDigest`
 * excludes `.prospec/`, so review- and test-provenance both stay green when a
 * review round corrects a REQ's behavior and the correction is never folded back
 * into its `**Spec:**` block — and archive then copies the pre-review text verbatim
 * into the trust zone, reverting the fix.
 *
 * Every branch fails CLOSED. Absent → fail (no baseline proves anything); mismatch
 * → fail (the block moved after review saw it); present-but-unreadable → fail with
 * its OWN reason, because reporting that as "stale" would send the author to edit a
 * file they cannot read. Only two things pass without a comparison: a scale that
 * carries no delta-spec (nothing graduates verbatim from it) and a backfill proven
 * by `backfill-draft.md` — a proven backfill never runs review, so no baseline can
 * ever exist for it and the alternative would be making every backfill permanently
 * unarchivable. `scale` alone buys nothing, matching the other two gates.
 *
 * Audited statuses come from the shared `PROVENANCE_AUDITED_STATUSES`, so all three
 * provenance gates cover the same window — `verified` included, which is where this
 * one earns its keep: the landing blocks graduate at archive, after verify.
 */
export function evaluateDeltaSpecProvenance(src: DeltaSpecProvenanceSource): CheckOutcome {
  if (!src.available) {
    return skipped('delta-spec-provenance', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  const fail = (c: DeltaSpecProvenanceSource['changes'][number], detail: string): void => {
    findings.push({
      check: 'delta-spec-provenance',
      ...(c.current_digest !== null && c.recorded_digest !== null ? { evidence_stale: true } : {}),
      severity: 'fail',
      source_path: c.source_path,
      detail,
    });
  };
  for (const c of src.changes) {
    if (!isProvenanceAudited(c.status)) continue;
    // Nothing graduates verbatim from a change with no delta-spec.
    if (!c.delta_spec_present) continue;
    // Draft-gated exactly like the other two gates (issue #103).
    if (c.scale === 'backfill' && c.backfill_draft_present) continue;
    if (c.current_digest === null) {
      fail(
        c,
        `delta-spec for change "${c.name}" could not be read — its landing blocks cannot be ` +
          `proven current, so archive must not graduate them`,
      );
    } else if (c.recorded_digest === null) {
      fail(
        c,
        `no delta-spec baseline recorded for change "${c.name}" — run ` +
          `\`prospec check --record-review\` so the \`**Spec:**\` blocks archive graduates ` +
          `can be proven to match what review saw`,
      );
    } else if (c.recorded_digest !== c.current_digest) {
      fail(
        c,
        `stale delta-spec for change "${c.name}": the delta-spec changed since the recorded ` +
          `baseline. If review corrected behavior, fold the correction into the \`**Spec:**\` ` +
          `block and re-record; the block, not the code, is what archive copies verbatim`,
      );
    }
  }
  return outcome('delta-spec-provenance', findings, src.changes.map((c) => c.name));
}

/**
 * Delta-spec landing fidelity — surfaces at every `prospec check` the trust-zone
 * bullet loss that archive catches fail-closed only at graduation, after the
 * feature commit (REQ-CLI-034). For each MODIFIED entry whose `**Spec:**` block
 * replaces an existing REQ body, the undeclared drops are computed from the SAME
 * `assessDrops` the archive write path uses (issue #202), so a finding here and
 * archive's refusal can never disagree.
 *
 * A mis-pointing routing header (`**Feature:**` naming a feature that does not host
 * the REQ id) → fail, so it can no longer pass by skipping the comparison (issue
 * #211). A MODIFIED `**Spec:**` label whose block holds no content → fail, after the
 * routing verdict as archive orders its refusals (issue #409). Undeclared drop → fail
 * (naming the REQ and the bullet); a stale declaration and a prose `**Dropped:**`
 * block that declares nothing → warn; a declared drop and an excluded entry
 * (ADDED-like or no Spec block) produce nothing.
 */
export function evaluateDeltaSpecLandingFidelity(
  src: DeltaSpecLandingFidelitySource,
): CheckOutcome {
  if (!src.available) {
    return skipped('delta-spec-landing-fidelity', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  for (const e of src.entries) {
    // Routing-header resolution comes FIRST — a MODIFIED/REMOVED entry whose
    // `**Feature:**` names a feature that does not host the REQ id, while the REQ
    // demonstrably lives in ANOTHER feature, fails regardless of whether it carries
    // a Spec block (so a REMOVED or a Spec-less MODIFIED cannot dodge it). This is
    // the reproducible #211 misplacement: landing it would append a stale duplicate
    // in the wrong feature. `not-found` (the REQ lives nowhere yet) is left to the
    // existing exclusion below — it is a legitimate create-and-deprecate shape, not
    // a mis-route. Archive refuses the SAME wrong-feature entry from the SAME
    // classifier, so a finding here and its refusal agree.
    if (e.resolution.kind === 'wrong-feature') {
      findings.push({
        check: 'delta-spec-landing-fidelity',
        severity: 'fail',
        source_path: e.source_path,
        detail:
          `${e.reqId} in change "${e.change}": its \`**Feature:**\` names "${e.feature}", but ` +
          `the REQ lives in "${e.resolution.home}" — route it to that feature, or express a ` +
          `cross-feature move explicitly (a mis-pointing header would append a stale duplicate)`,
      });
      continue;
    }
    // A pasted REQ heading ends the block on its first line, so the entry would read
    // as "no Spec block" below and archive would graduate the change without its new
    // body. Archive refuses the SAME entry from the SAME verdict.
    if (e.emptySpec !== null) {
      const ended =
        e.emptySpec.boundary === null
          ? 'the entry ends'
          : `\`${e.emptySpec.boundary}\` ends it`;
      findings.push({
        check: 'delta-spec-landing-fidelity',
        severity: 'fail',
        source_path: e.source_path,
        detail:
          `${e.reqId} in change "${e.change}": its \`**Spec:**\` block holds no content — ${ended} ` +
          `before any text, so archive would refuse it; write the resulting REQ body under the label ` +
          `without its \`#### REQ-…\` heading`,
      });
    }
    // A non-empty `**Dropped:**` block that parsed to zero declarations is prose,
    // not an assertion the tool can act on — warn so a "none" is not mistaken for a
    // verified claim (issue #202 M1).
    if (e.droppedBlockPresent && e.declared.length === 0) {
      findings.push({
        check: 'delta-spec-landing-fidelity',
        severity: 'warn',
        source_path: e.source_path,
        detail:
          `${e.reqId} in change "${e.change}": its \`**Dropped:**\` block carries text but no list ` +
          `item, so nothing is declared — write each dropped bullet as a \`- \` item, or remove the block`,
      });
    }
    // Excluded from the drop comparison — resolution already passed above, so this
    // is a REMOVED entry or a MODIFIED with no `**Spec:**` block (nothing to diff).
    if (e.landing === '' || e.existingBody === null) continue;
    const sets = assessDrops(e.existingBody, e.landing, e.declared);
    for (const bullet of sets.undeclared) {
      findings.push({
        check: 'delta-spec-landing-fidelity',
        severity: 'fail',
        source_path: e.source_path,
        detail:
          `${e.reqId} in change "${e.change}": the \`**Spec:**\` landing block drops an authored ` +
          `trust-zone bullet without declaring it — restore it into the body or list it under ` +
          `\`**Dropped:**\`: ${bullet.text.trim()}`,
      });
    }
    for (const bullet of sets.stale) {
      findings.push({
        check: 'delta-spec-landing-fidelity',
        severity: 'warn',
        source_path: e.source_path,
        detail:
          `${e.reqId} in change "${e.change}": \`**Dropped:**\` declares a bullet the landing block ` +
          `did not drop (stale declaration — the delta-spec may describe an older body): ${bullet.text.trim()}`,
      });
    }
  }
  return outcome('delta-spec-landing-fidelity', findings, src.changes);
}

/**
 * Metadata completeness — a change whose metadata.yaml is missing a required
 * field (name/created_at/status/scale), or that is verified/archived yet records
 * no prospec-verify S/A grade in quality_log, fails (FAIL-class). Backs the
 * prospec-archive Entry Gate so incomplete metadata cannot enter the permanent
 * record. In-progress changes (story/plan/tasks/implemented) are exempt from the
 * grade rule — the collector only sets missing_verify_grade for graded statuses.
 * An unavailable source (no `.prospec/changes/`) skips, never a fabricated pass.
 */
export function evaluateMetadataCompleteness(src: MetadataCompletenessSource): CheckOutcome {
  if (!src.available) {
    return skipped('metadata-completeness', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  for (const c of src.changes) {
    if (c.missing_fields.length > 0) {
      findings.push({
        check: 'metadata-completeness',
        severity: 'fail',
        source_path: c.source_path,
        detail:
          `incomplete metadata for change "${c.name}": missing required field(s) ` +
          `${c.missing_fields.join(', ')}`,
      });
    }
    if (c.missing_verify_grade) {
      findings.push({
        check: 'metadata-completeness',
        severity: 'fail',
        source_path: c.source_path,
        detail:
          `change "${c.name}" is ${c.status} but quality_log records no ` +
          `prospec-verify S/A grade`,
      });
    }
  }
  return outcome('metadata-completeness', findings, src.changes.map((c) => c.name));
}

/**
 * Knowledge size budget — a measured knowledge file over the budget its load
 * surface is graded against warns (REQ-LIB-027). Every surface is graded through
 * one registry (`KNOWLEDGE_SIZE_RULES`), so which budget applies and what an
 * over-budget file should DO about it live together instead of in per-kind
 * branches; only a surface whose rule declares a `lineKey` is graded on lines.
 * WARN-class by default: the progressive-loading budget is a pressure signal. With
 * `knowledge.size_ratchet` configured, an over-budget unit of a ratchet-governed
 * kind (L1/L2) that grew past its merge-base size, or whose path is absent at the
 * merge-base, fails instead (REQ-LIB-111) — existing debt stays a warn, new debt
 * breaks the build — and a ratchet that cannot
 * be resolved fails closed on `.prospec.yaml`, naming the fix for its cause. L0
 * (agent-injected config) is out of scope. An unavailable source (no knowledge base)
 * skips, never a fabricated pass.
 */
export function evaluateKnowledgeSize(src: KnowledgeSizeSource): CheckOutcome {
  if (!src.available) {
    return skipped('knowledge-size', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  // The prose `detail` and the structured `knowledge_size` are two views of the
  // same fact — kept side by side so the `detail` wording stays byte-identical
  // (existing consumers/tests read it) while the formatter groups off the struct.
  const push = (
    severity: 'warn' | 'fail',
    source_path: string,
    detail: string,
    knowledge_size: KnowledgeSizeFinding,
  ): void => {
    findings.push({ check: 'knowledge-size', severity, source_path, detail, knowledge_size });
  };
  const ratchet = src.ratchet;
  if (ratchet?.status === 'unresolvable') {
    // No `knowledge_size`: this finding measures no file (REQ-LIB-054).
    const base = ratchet.base_ref === undefined ? '' : ` (base \`${ratchet.base_ref}\`)`;
    findings.push({
      check: 'knowledge-size',
      severity: 'fail',
      source_path: '.prospec.yaml',
      detail: `knowledge.size_ratchet${base} cannot be resolved: ${ratchet.reason} — ${RATCHET_REMEDY[ratchet.cause]}`,
      ratchet_unresolvable: { cause: ratchet.cause },
    });
  }
  const overUnit = (
    item: KnowledgeSizeItem,
    rule: KnowledgeSizeRule,
    unit: 'tokens' | 'lines',
    budgetKey: keyof KnowledgeSizeBudget,
    measured: string,
  ): void => {
    const budget = src.budget[budgetKey];
    const actual = item[unit];
    const facts: KnowledgeSizeFinding = {
      surface: rule.label,
      budget_key: budgetKey,
      budget,
      actual,
      unit,
      tier: 'over',
      remedy: rule.remedy,
    };
    const over = `${rule.label} over ${unit === 'tokens' ? 'token' : 'line'} budget`;
    const graded = ratchetGrade(ratchet, rule, item, unit, budget);
    if (graded !== undefined) Object.assign(facts, graded.facts);
    if (graded === undefined || !graded.grew || !('base_actual' in graded.facts)) {
      push('warn', item.source_path, `${over}: ${measured} > ${budget} ${budgetKey} budget — ${rule.remedy}`, facts);
      return;
    }
    const at = `at merge-base ${graded.facts.base_commit.slice(0, 12)}`;
    // The compared size, when carriage returns made it differ from the reported one.
    const lf = graded.facts.ratchet_actual !== undefined
      ? ` (${graded.facts.ratchet_actual} ${unit} without carriage returns)`
      : '';
    // A path the merge-base lacks (new, or renamed) has no size to have grown from.
    const detail =
      graded.facts.base_actual === null
        ? `${over} and absent ${at} (a new or renamed path): ${measured}${lf} > ${budget} ${budgetKey} budget — ${rule.remedy}`
        : `${over} and grew past its merge-base size: ${measured}${lf} > ${budget} ${budgetKey} budget; ` +
          `${graded.facts.base_actual} ${unit} ${at} — ${rule.remedy}`;
    push('fail', item.source_path, detail, facts);
  };
  for (const item of src.items) {
    const rule: KnowledgeSizeRule = KNOWLEDGE_SIZE_RULES[item.kind];
    const tokenBudget = src.budget[rule.tokenKey];
    // the same predicate the ratchet picked its merge-base targets with
    const over = overBudgetUnits(item.kind, src.budget, item);
    if (over.tokens) {
      overUnit(item, rule, 'tokens', rule.tokenKey, `${item.tokens} tokens (${TOKEN_ESTIMATOR_LABEL})`);
    } else if (src.budget.headroom !== undefined) {
      const headroomThreshold = Math.floor(tokenBudget * src.budget.headroom);
      if (item.tokens > headroomThreshold) {
        push(
          'warn',
          item.source_path,
          `${rule.label} pressure signal: ${item.tokens} tokens (${TOKEN_ESTIMATOR_LABEL}) ` +
            `approaches ${tokenBudget} ${rule.tokenKey} budget (headroom ${src.budget.headroom})`,
          {
            surface: rule.label,
            budget_key: rule.tokenKey,
            budget: tokenBudget,
            actual: item.tokens,
            unit: 'tokens',
            tier: 'headroom',
          },
        );
      }
    }
    if (rule.lineKey === undefined) continue;
    if (over.lines) {
      overUnit(item, rule, 'lines', rule.lineKey, `${item.lines} lines`);
    }
  }
  return outcome('knowledge-size', findings);
}

const GENERATED_ARTIFACTS_OWNER = 'knowledge.generated_artifacts';

const REFUSAL_WHY: Record<UnsupportedModulePathSource['paths'][number]['reason'], string> = {
  outside: 'it resolves outside the project',
  magic: 'it begins with git pathspec magic',
  brace: 'git does not expand braces',
  dotdot: 'a glob with a `..` segment can leave the project',
  absolute: 'an absolute glob is not project-relative',
};

/** Module paths the source digest cannot read as written (REQ-LIB-107) — WARN-only. */
export function evaluateUnsupportedModulePaths(src: UnsupportedModulePathSource): CheckOutcome {
  if (!src.available) return skipped('unsupported-module-path', src.reason ?? 'source unavailable');
  const findings: DriftFinding[] = src.paths.map((p) => ({
    check: 'unsupported-module-path',
    severity: 'warn',
    source_path: p.source_path,
    // A refused module path drops its files from freshness; a refused generated pattern keeps them in.
    detail: `unsupported module path: ${p.owner} declares \`${p.path}\`, ${p.owner === GENERATED_ARTIFACTS_OWNER
      ? 'which excludes nothing from the source digest or last_src_commit'
      : 'which the source digest and last_src_commit read nothing through'} — ${REFUSAL_WHY[p.reason]}. Rewrite: ${p.hint}.`,
  }));
  return outcome('unsupported-module-path', findings);
}

/** The fix an unresolvable ratchet names, by cause — so a mistyped base is not sent to
 *  CI's checkout depth, nor a shallow clone to `.prospec.yaml`. `ref` cannot tell an
 *  unknown ref from missing history or a failed read, so it names all three. */
const RATCHET_REMEDY: Record<KnowledgeSizeRatchetCause, string> = {
  config: 'correct `knowledge.size_ratchet.base`',
  history: 'fetch the base ref with full history (CI: `actions/checkout` with `fetch-depth: 0`)',
  ref:
    'correct `knowledge.size_ratchet.base`, or fetch the base ref with full history ' +
    '(CI: `actions/checkout` with `fetch-depth: 0`), then re-run',
  environment: 're-run inside a git work tree whose objects git can read',
};

/**
 * The ratchet's verdict on one over-budget unit: undefined when the ratchet does
 * not apply (not configured, unresolvable, or a kind it does not govern), otherwise
 * the structured facts to attach and whether the unit fails: measured without carriage
 * returns it is still over `budget` and either grew past its equally normalized merge-base
 * size or its path is absent at the merge-base (`null`) — new debt, whose detail says
 * absent rather than grown. The normalized current size rides along as `ratchet_actual`
 * whenever it differs from the raw measurement.
 */
function ratchetGrade(
  ratchet: KnowledgeSizeSource['ratchet'],
  rule: KnowledgeSizeRule,
  item: KnowledgeSizeItem,
  unit: 'tokens' | 'lines',
  budget: number,
):
  | { grew: false; facts: { base_commit: string; ratchet_skipped: string } }
  | { grew: boolean; facts: { base_commit: string; base_actual: number | null; ratchet_actual?: number } }
  | undefined {
  if (ratchet?.status !== 'resolved' || !rule.ratchet || item.ratchet === undefined) return undefined;
  if ('skipped' in item.ratchet) {
    return { grew: false, facts: { base_commit: ratchet.merge_base, ratchet_skipped: item.ratchet.skipped } };
  }
  const base = item.ratchet.base === null ? null : item.ratchet.base[unit];
  // the merge-base text was measured without carriage returns, so compare it with the
  // equally normalized current text — never with the reported (raw) measurement
  const current = (item.lf_measure ?? item)[unit];
  // Over budget only by its carriage returns, the same content checked out with LF has no
  // finding at all — so the ratchet fails a unit only when its normalized size is over too.
  const grew = current > budget && (base === null || current > base);
  // the compared value travels with the finding only when it differs from the raw `actual`,
  // so a reader can pair it with `base_actual` on one basis
  return {
    grew,
    facts: {
      base_commit: ratchet.merge_base,
      base_actual: base,
      ...(current === item[unit] ? {} : { ratchet_actual: current }),
    },
  };
}

/**
 * Budget overrides — any token_budget override > default must have an adjacent YAML
 * comment, and a shipped budget key (skill / reference) written into token_budget is
 * flagged as ineffective: the schema strips it, so nothing else would tell the user.
 */
export function evaluateBudgetOverrides(src: BudgetOverrideSource): CheckOutcome {
  if (!src.available) {
    return skipped('unjustified-budget-override', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  for (const override of src.overrides) {
    if (!override.hasComment) {
      findings.push({
        check: 'unjustified-budget-override',
        severity: 'warn',
        source_path: src.source_path,
        line: override.line,
        detail: `unjustified budget override: token_budget.${override.key} is set to ${override.value} (default ${override.defaultValue}) without a comment. Add a comment explaining why this module needs more space.`,
      });
    }
  }
  for (const key of src.ineffective) {
    findings.push({
      check: 'unjustified-budget-override',
      severity: 'warn',
      source_path: src.source_path,
      line: key.line,
      detail: `ineffective budget override: token_budget.${key.key} ships with prospec and is not a per-project setting — the value written here binds nothing. Remove the line.`,
    });
  }
  return outcome('unjustified-budget-override', findings);
}

/**
 * Canonical Doc Drift — compares present canonical docs against template-rendered content.
 * WARN-class: divergent docs should be replaced with `prospec init` or manual sync.
 */
export function evaluateCanonicalDocDrift(src: CanonicalDocDriftSource): CheckOutcome {
  if (!src.available) {
    return skipped('canonical-doc-drift', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  for (const doc of src.docs) {
    if (!doc.matches) {
      findings.push({
        check: 'canonical-doc-drift',
        severity: 'warn',
        source_path: doc.source_path,
        detail: `canonical doc drift: ${doc.source_path} diverges from its template-rendered content. Restore it using its canonical template.`,
      });
    }
  }
  return outcome('canonical-doc-drift', findings);
}

/**
 * Test provenance — an audited change must carry a recorded test run whose
 * digest still matches the current code AND whose exit code is zero (REQ-LIB-033).
 * Absent → fail (the suite was never recorded); digest mismatch → fail (code
 * changed since the run); non-zero exit → fail (the suite failed). FAIL-class:
 * this is what makes verify's test dimension a machine verdict instead of an
 * agent's self-report. The audited statuses are `PROVENANCE_AUDITED_STATUSES` —
 * the same registry review-provenance reads, so the two gates cannot cover
 * different windows; a change before tests are due is exempt and `archived` is
 * unreachable. An unavailable source (not git / no changes dir / no digest) skips.
 *
 * **A recorded failure outranks an unresolvable command.** When the test command
 * cannot run on this machine (unset, or a Windows shim), the missing/stale
 * branches skip honestly — you cannot demand a run that cannot spawn — but a
 * recorded non-zero exit still FAILs: it is a fact that needs no runnable command
 * (issue #103; same principle as the backfill ordering below, one level up).
 *
 * **The backfill relaxation is per-branch, not wholesale.** A proven backfill
 * (`backfill-draft.md` present) records pre-existing brownfield code, so a
 * *missing* or *stale* record is the expected "outcome unknown" state and is
 * exempt — but a recorded run that actually FAILED is never exempt, because the
 * verify skill's own contract is "never suppress a recorded non-zero exit" and
 * that dimension now adopts this status verbatim. The relaxation keys on the
 * draft, not on the hand-editable `scale`, so `scale: backfill` cannot be typed
 * into metadata to bypass the tested-code gate for new work.
 *
 * Change scope uses the target capture in place of the shared digest.
 */
/**
 * The status-independent, single-change test-evidence policy both lifecycle
 * entrances (`change status implemented`, `review merge`) and the drift
 * evaluator below share (REQ-LIB-080). Pure over the collected facts; it reads
 * no lifecycle status, so a change at `tasks` is judged exactly like one at
 * `implemented` — the audit-scope filter is the drift evaluator's alone.
 *
 * Branch order is the contract: a known non-zero failure (durable provenance
 * OR the latest attempt with an actual non-zero exit) refuses FIRST, before the
 * no-command and proven-backfill exemptions, so neither a stale+failing
 * backfill record nor a command that stopped resolving can suppress a red run.
 * The latest attempt is judged before any older passing provenance, so an old
 * PASS never masks a newer failure. An exemption is `exempt`, never `pass`:
 * the caller records it as not-adjudicated.
 */
export function evaluateChangeTestEvidence(
  facts: TestEvidenceFacts,
  tierPolicy: TestEvidencePolicy = DEFAULT_TEST_EVIDENCE_POLICY,
): TestEvidenceDecision {
  const attempt = facts.latestAttempt;
  const attemptDetail = attempt
    ? [
        attempt.command ? `command \`${attempt.command}\`` : '',
        attempt.exitCode !== undefined ? `exited ${attempt.exitCode}` : '',
        attempt.signal ? `signal ${attempt.signal}` : '',
        attempt.reason ?? '',
      ].filter(Boolean).join('; ')
    : '';
  const attemptFailed =
    attempt !== undefined &&
    attempt.outcome === 'failed' &&
    typeof attempt.exitCode === 'number' &&
    attempt.exitCode !== 0;
  const failedAttemptId = attemptFailed && attempt.id !== '' ? attempt.id : undefined;
  const refuse = (
    reason: string,
    knownFailure = false,
  ): Extract<TestEvidenceDecision, { verdict: 'refuse' }> => ({
    verdict: 'refuse',
    reason,
    knownFailure,
    ...(knownFailure && failedAttemptId !== undefined ? { failedAttemptId } : {}),
  });

  if (
    facts.recordedExitCode !== 0 &&
    (facts.recordedExitCode !== null || facts.recordedDigest !== null)
  ) {
    return refuse(
      `failing test run for change "${facts.changeName}": \`${facts.recordedCommand}\` exited ` +
        `${facts.recordedExitCode === null ? 'without a status' : facts.recordedExitCode}` +
        (facts.recordedDigest === facts.currentDigest ? '' : ' (and the record is stale)'),
      true,
    );
  }
  if (attemptFailed) {
    return refuse(
      `failing test attempt for change "${facts.changeName}"${attemptDetail ? ` — ${attemptDetail}` : ''}`,
      true,
    );
  }
  if (facts.commandUnavailableReason != null) {
    return { verdict: 'exempt', exemption: 'no-command', reason: facts.commandUnavailableReason };
  }
  const provenBackfill = facts.scale === 'backfill' && facts.backfillDraftPresent;
  // Never a `pass`: the two verdicts an unmet-evidence case can take, so the
  // attempt-unavailable marker below can be spread onto either.
  const insufficient = (
    reason: string,
  ): Extract<TestEvidenceDecision, { verdict: 'exempt' | 'refuse' }> =>
    provenBackfill ? { verdict: 'exempt', exemption: 'proven-backfill', reason } : refuse(reason);

  // Tier (REQ-LIB-118): after the known failures and the machine-wide
  // no-command exemption, before the unavailable-attempt exemption and the
  // identity checks — so a scoped command that cannot spawn never exempts an
  // entrance that requires the full run, and a Knowledge-excluding project's
  // scoped record is refused for its tier rather than as an incompatible identity.
  const rejectedTier = [attempt?.tier ?? 'full', ...(facts.recordedDigest !== null ? [facts.recordedTier ?? 'full'] : [])]
    .find((tier) => !(tierPolicy.acceptedTiers as readonly string[]).includes(tier));
  if (rejectedTier !== undefined) {
    const reason = rejectedTier === 'unrecognized'
      ? `unrecognized test evidence tier for change "${facts.changeName}" — re-run \`prospec check --record-tests --change ${facts.changeName}\``
      : `${rejectedTier} test run for change "${facts.changeName}" does not satisfy this gate, which requires a full run — run \`prospec check --record-tests --change ${facts.changeName}\``;
    // The ungradeable marker belongs to an attempt this entrance would accept: an
    // unspawnable SCOPED command says nothing about the full command, so a full-only
    // entrance reports the tier (FAIL in drift), not an ungraded skip.
    const attemptAccepted = (tierPolicy.acceptedTiers as readonly string[]).includes(attempt?.tier ?? 'full');
    return { ...insufficient(reason), ...(attempt?.outcome === 'unavailable' && attemptAccepted ? { attemptUnavailable: true } : {}) };
  }

  if (attempt?.outcome === 'unavailable') {
    const inputsMoved = facts.currentDigest !== null && typeof attempt.beforeDigest === 'string' && attempt.beforeDigest !== facts.currentDigest;
    const reason = `test command unavailable: latest attempt for change "${facts.changeName}"${attemptDetail ? ` — ${attemptDetail}` : ''}${indexInputsHint(inputsMoved)} — restore the test command, then re-run \`prospec check --record-tests\``;
    // The spawn failure proves the command unavailable only for the inputs it
    // ran against; once the command resolves again and the inputs moved, the
    // attempt is a stale fact and a re-run is due — never an exemption. The
    // marker rides BOTH verdicts: the drift evaluator's per-subject skip for an
    // ungradeable attempt must outrank the proven-backfill relaxation, or a
    // change whose command cannot even spawn adjudicates as a PASS.
    if (facts.currentDigest !== null && attempt.beforeDigest === facts.currentDigest) {
      return { verdict: 'exempt', exemption: 'no-command', reason };
    }
    return { ...insufficient(reason), attemptUnavailable: true };
  }

  if (attempt && attempt.outcome !== 'passed') {
    return insufficient(
      `uncertified test attempt (${attempt.outcome}) for change "${facts.changeName}"${attemptDetail ? ` — ${attemptDetail}` : ''} — re-run \`prospec check --record-tests\``,
    );
  }
  if (facts.currentIdentity?.scope === CHANGE_EVIDENCE_SCOPE && facts.currentDigest === null) {
    return insufficient(`unprovable test scope for change "${facts.changeName}": ${facts.snapshotReason ?? 'change inputs unavailable'}`);
  }
  if (facts.recordedDigest === null) {
    return insufficient(
      `no test run recorded for change "${facts.changeName}" — run \`prospec check --record-tests\` before prospec-verify`,
    );
  }
  if (!facts.versionSupported) {
    return insufficient(
      `legacy or unknown test evidence for change "${facts.changeName}" — run one valid test attempt with \`prospec check --record-tests\``,
    );
  }
  const current = facts.currentIdentity;
  const record = facts.recordedIdentity;
  const projected = current?.scope === TEST_EVIDENCE_SCOPE || current?.scope === CHANGE_EVIDENCE_SCOPE;
  const policy = TestPolicySchema.safeParse(current?.testPolicy);
  const matchesProjection = (value: TestEvidenceIdentity | undefined): boolean => {
    if (!current || !value || !policy.success || recognizedEvidenceScope(value, 'test') !== current.scope) return false;
    const parsed = TestPolicySchema.safeParse(value.testPolicy);
    return parsed.success && (policy.data.version === 1
      ? parsed.data.version === 1 && parsed.data.excluded_path === policy.data.excluded_path
      : parsed.data.version === 2 && value.scopeDigest === record?.scopeDigest);
  };
  const legacyIdentity = (value: TestEvidenceIdentity | undefined): boolean =>
    value === undefined || recognizedEvidenceScope(value, 'test') === EVIDENCE_SCOPE;
  if (projected
    ? !current || recognizedEvidenceScope(current, 'test') !== current.scope || !matchesProjection(record) || !matchesProjection(attempt?.identity)
      || !facts.recordedDate || facts.recordedDate !== attempt?.date
      || !facts.currentCommand || facts.recordedCommand !== facts.currentCommand || attempt?.command !== facts.currentCommand
    : !legacyIdentity(current) || !legacyIdentity(record) || !legacyIdentity(attempt?.identity)) {
    return insufficient(`incompatible test evidence policy or run identity for change "${facts.changeName}" — re-run \`prospec check --record-tests\``);
  }
  const attemptMatches =
    attempt !== undefined &&
    attempt.id !== '' &&
    attempt.id === facts.recordedAttemptId &&
    attempt.beforeDigest === facts.recordedDigest &&
    attempt.afterDigest === facts.recordedDigest &&
    attempt.exitCode === 0;
  if (!attemptMatches) {
    return insufficient(
      `uncertified test attempt (${attempt?.outcome || 'missing'}) for change "${facts.changeName}" — re-run \`prospec check --record-tests\``,
    );
  }
  const scopeChanged = current?.scope === CHANGE_EVIDENCE_SCOPE && current.scopeDigest !== record?.scopeDigest;
  if (scopeChanged || facts.currentDigest === null || facts.recordedDigest !== facts.currentDigest) {
    const decision = insufficient(
      `stale test run for change "${facts.changeName}": code changed since the recorded run or current inputs are unprovable${facts.currentDigest === null ? (facts.snapshotReason ? ` (${facts.snapshotReason})` : '') : indexInputsHint(facts.currentDigest !== facts.recordedDigest)} — re-run \`prospec check --record-tests\``,
    );
    return decision.verdict === 'refuse' && facts.currentDigest !== null
      ? { ...decision, evidenceStale: true }
      : decision;
  }
  // Reuse payloads (REQ-LIB-119) only ever ride a pass, and only for a full run:
  // a scoped record certified fresh at review merge is never offered as reuse.
  const fullTier = attempt.tier === undefined && facts.recordedTier === undefined;
  const reuse: TestEvidenceReuse | undefined = !fullTier
    ? undefined
    : projected
      ? (policy.success ? {
          attempt_id: attempt.id, date: facts.recordedDate!, command: facts.recordedCommand, exit_code: 0,
          test_policy: policy.data, reason: policy.data.version === 2
            ? 'compatible change inputs and scope; original successful full test run reused'
            : 'compatible effective test inputs; Knowledge excluded by policy; original successful run reused',
        } : undefined)
      : facts.fullRunReuse && facts.recordedDate && facts.recordedDate === attempt.date
          && facts.currentCommand && facts.recordedCommand === facts.currentCommand && attempt.command === facts.currentCommand
        ? {
            attempt_id: attempt.id, date: facts.recordedDate, command: facts.recordedCommand, exit_code: 0,
            test_policy: FULL_RUN_REUSE_POLICY,
            reason: 'certified full run of this change under unchanged repository inputs (Knowledge included) and the same command',
          }
        : undefined;
  return { verdict: 'pass', attemptId: attempt.id, ...(reuse ? { reuse } : {}) };
}

/**
 * The shared policy's view of one collected drift-source change — a straight
 * projection of the facts the collector read, with no derived verdict in
 * between. `evaluateChangeTestEvidence` owns the certification predicate
 * (linked attempt id + both digests + exit 0); a second, collector-side copy of
 * it would be one more place for the two to disagree.
 */
function testEvidenceFactsOf(
  c: TestProvenanceChange,
  src: TestProvenanceSource,
): TestEvidenceFacts {
  return {
    changeName: c.name,
    scale: c.scale,
    backfillDraftPresent: c.backfill_draft_present,
    commandUnavailableReason: src.command_unavailable_reason ?? null,
    currentDigest: c.scoped ? c.scoped.digest : src.current_digest,
    currentIdentity: c.scoped?.identity ?? src.current_identity,
    currentCommand: src.current_command,
    snapshotReason: c.scoped ? c.scoped.reason : src.snapshot_reason,
    ...(src.full_run_reuse ? { fullRunReuse: true as const } : {}),
    recordedDigest: c.recorded_digest,
    recordedIdentity: c.recorded_identity,
    recordedDate: c.recorded_date,
    recordedExitCode: c.recorded_exit_code,
    recordedCommand: c.recorded_command,
    recordedAttemptId: c.recorded_attempt_id,
    versionSupported: c.version_supported ?? false,
    ...(c.recorded_tier !== undefined ? { recordedTier: c.recorded_tier } : {}),
    latestAttempt: c.attempt_outcome
      ? {
          ...(c.attempt_tier !== undefined ? { tier: c.attempt_tier } : {}),
          id: c.attempt_id ?? '',
          identity: c.attempt_identity,
          date: c.attempt_date,
          outcome: c.attempt_outcome,
          command: c.attempt_command || undefined,
          exitCode: c.attempt_exit_code,
          signal: c.attempt_signal || undefined,
          reason: c.attempt_reason || undefined,
          beforeDigest: c.attempt_before_digest,
          afterDigest: c.attempt_after_digest,
        }
      : undefined,
  };
}

export function evaluateTestProvenance(src: TestProvenanceSource): CheckOutcome {
  if (!src.available) {
    return skipped('test-provenance', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  const testEvidence: Record<string, TestEvidenceReuse> = Object.create(null);
  const unavailableReasons = src.command_unavailable_reason != null ? [src.command_unavailable_reason] : [];
  // Per-change skips: a change whose run could not be graded because the command
  // was unavailable (machine-wide, or its own latest attempt). When every audited
  // change is in this state the whole check skips (below); when a sibling produces
  // findings the check FAILs for the sibling, and THESE entries keep the ungraded
  // change from reading as a pass in a per-change adjudication.
  const subjectSkips: Record<string, string> = Object.create(null);
  for (const c of src.changes) {
    if (!isProvenanceAudited(c.status)) continue;
    const decision = evaluateChangeTestEvidence(testEvidenceFactsOf(c, src));
    if (decision.verdict === 'pass') {
      if (decision.reuse) testEvidence[c.name] = decision.reuse;
      continue;
    }
    // An attempt-level unavailable command keeps the drift check's historical
    // honest skip whether or not the inputs moved since (the gates alone demand
    // the re-run), and it is judged BEFORE the proven-backfill relaxation — the
    // pre-refactor branch order. Reversing the two drops the change's name from
    // `subject_skips`, and `adjudicateChangeCheck` then reads "no finding under
    // its prefix" as a PASS for a change whose suite cannot even spawn.
    if (decision.attemptUnavailable) {
      if (src.command_unavailable_reason == null) unavailableReasons.push(decision.reason);
      subjectSkips[c.name] = decision.reason;
      continue;
    }
    if (decision.verdict === 'exempt') {
      if (decision.exemption === 'proven-backfill') continue;
      if (src.command_unavailable_reason == null) unavailableReasons.push(decision.reason);
      subjectSkips[c.name] = decision.reason;
      continue;
    }
    findings.push({ check: 'test-provenance', severity: 'fail', source_path: c.source_path, detail: decision.reason,
      ...(decision.evidenceStale ? { evidence_stale: true } : {}),
    });
  }
  const subjects = src.changes.map((c) => c.name);
  if (findings.length === 0 && unavailableReasons.length > 0 && Object.keys(testEvidence).length === 0) {
    return skipped('test-provenance', unavailableReasons.join('; '), subjects);
  }
  return { ...outcome('test-provenance', findings, subjects, subjectSkips),
    ...(Object.keys(testEvidence).length > 0 ? { testEvidence } : {}) };
}

/**
 * Constitution severity — every principle heading must carry an RFC-2119 tag so
 * verify can grade a violation by weight (REQ-LIB-032). WARN-class: an untagged
 * rule is still auditable, verify just falls back to judgment grading for it, so
 * this is a pressure signal against severity-free prose, never a build breaker.
 * Emits the rule inventory verify audits 1:1 against; an unavailable source (no
 * Constitution, or one declaring no principles) skips — no facts must never
 * present as a pass.
 */
export function evaluateConstitutionSeverity(src: ConstitutionRuleSource): CheckOutcome {
  if (!src.available) {
    return skipped('constitution-severity', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = src.rules
    .filter((r) => r.severity === null)
    .map((r) => ({
      check: 'constitution-severity' as const,
      severity: 'warn' as const,
      source_path: src.source_path,
      line: r.line,
      detail:
        `untagged principle: "${r.name}" carries no [MUST]/[SHOULD]/[MAY] severity — ` +
        'verify cannot grade its violation by weight',
    }));
  findings.push(...src.rules.flatMap((r) => stationDeclarationFindings(r, src.source_path)));
  // A Constitution that parsed rules but only the seeded starter set — no
  // project-authored principle survives subtracting the seed names — leaves
  // verify's audit and the Entry/Exit gates with nothing real to grade. The
  // empty/absent Constitution is a separate `skipped` outcome (collector).
  const hasProjectAuthored = src.rules.some(
    (r) => !SEEDED_CONSTITUTION_RULE_NAMES.has(r.name),
  );
  if (!hasProjectAuthored) {
    findings.push({
      check: 'constitution-severity',
      severity: 'warn',
      source_path: src.source_path,
      detail:
        'no project-authored principles: the Constitution declares only the seeded example ' +
        'rules and the Language Policy — verify and the Entry/Exit gates stay no-ops until ' +
        'real principles exist',
    });
  }
  return {
    ...outcome('constitution-severity', findings),
    constitution: { rules: src.rules },
  };
}

const KNOWN_STATIONS = new Set<string>(SDD_STATIONS);

/** A `stations:` declaration the slicer cannot honour as written — an unknown
 *  token (the rule never reaches that station's slice), `all` mixed with names
 *  (read as every station), or an empty list (read as undeclared). The two
 *  readings are the slicer's own predicates, so this WARN text cannot describe
 *  a behaviour the slicer no longer has. */
function stationDeclarationFindings(rule: ConstitutionRuleEntry, sourcePath: string): DriftFinding[] {
  const { stations } = rule;
  if (!Array.isArray(stations)) return [];
  const warn = (detail: string): DriftFinding => ({
    check: 'constitution-severity',
    severity: 'warn',
    source_path: sourcePath,
    line: rule.line,
    detail,
  });
  if (isUndeclaredStations(stations)) {
    return [warn(`empty stations declaration: "${rule.name}" lists no station — every station keeps it as undeclared`)];
  }
  const findings = stations
    .filter((t) => t !== 'all' && !KNOWN_STATIONS.has(t))
    .map((t) =>
      warn(`unknown station in stations declaration: "${rule.name}" names "${t}" — valid: all, ${SDD_STATIONS.join(', ')}`),
    );
  if (declaresEveryStation(stations)) {
    findings.push(warn(`redundant stations declaration: "${rule.name}" mixes all with station names — read as every station`));
  }
  return findings;
}

/**
 * Report change artifacts whose PROSE carries no character in the project's
 * artifact language (the collector strips fenced code before the test). Every finding is WARN-class: a fail tier for the committed record
 * needs a shrink-only legacy exemption first (see the collector), and a check
 * that reds a repo's pre-existing artifacts on day one gets switched off.
 */
export function evaluateArtifactLanguage(src: ArtifactLanguageSource): CheckOutcome {
  if (!src.available) {
    return skipped('artifact-language', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = src.files
    .filter((f) => !f.hasScript)
    .map((f) => ({
      check: 'artifact-language' as const,
      severity: 'warn' as const,
      source_path: f.path,
      detail:
        `no ${src.language} prose found — change artifacts are written in ` +
        `${src.language} (Constitution Language Policy)`,
    }));
  return outcome('artifact-language', findings);
}

/**
 * Language Policy drift — the Constitution's Language Policy Description no longer
 * matches the one rendered for the resolved scope, or still carries the old seed
 * (REQ-LIB-074). WARN-class: a fail tier would red every project whose owner
 * reworded the seeded Description on adoption day. `in-sync` and the legacy
 * English seed (nothing to migrate) emit nothing.
 */
export function evaluateLanguagePolicyDrift(src: LanguagePolicyDriftSource): CheckOutcome {
  if (!src.available) {
    return skipped('language-policy-drift', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  if (src.verdict === 'diverged' || src.verdict === 'stale-seed') {
    const cause =
      src.verdict === 'stale-seed'
        ? 'still carries the pre-path-scoped seed wording'
        : "no longer matches the Description generated for this project's resolved language scope";
    findings.push({
      check: 'language-policy-drift',
      severity: 'warn',
      source_path: src.source_path,
      detail:
        `Language Policy drift: the Constitution's Language Policy Description ${cause} ` +
        `(change artifacts: ${src.artifact_language}; trust zone: ${src.trust_zone_language}). ` +
        'Run `prospec upgrade` and accept the prospec-upgrade rewrite of that principle, or align ' +
        '`artifact_language` / `trust_zone_language` in .prospec.yaml with what the Constitution states.',
    });
  }
  return outcome('language-policy-drift', findings);
}

/**
 * Station reference map — the DEPLOYED instructions must still carry the map
 * `STATION_REFERENCES` declares (REQ-LIB-079).
 *
 * Checked per load point, not per file: a citation deleted from the phase that
 * needs it fails even while a Startup Loading summary still names the same file,
 * which is the loss this check exists for. Beyond that it fails a registered
 * reference that was never deployed, a deployed reference no load point claims,
 * a citation of a reference the registry does not know, and a rendered map whose
 * text no longer appears where it belongs (which is how a changed purpose or
 * condition surfaces). Every finding names the deployed file it was found in, so
 * the remedy — `prospec agent sync` at a matching source version — is locatable.
 */
export function evaluateSkillReferenceMap(src: SkillReferenceMapSource): CheckOutcome {
  if (!src.available) {
    return skipped('skill-reference-map', src.reason ?? 'source unavailable');
  }
  const findings: DriftFinding[] = [];
  const fail = (source_path: string, detail: string, line?: number) =>
    findings.push({
      check: 'skill-reference-map',
      severity: 'fail',
      source_path,
      ...(line === undefined ? {} : { line }),
      detail,
    });

  for (const deployment of src.deployments) {
    const entry = STATION_REFERENCES[deployment.skill];
    if (entry === undefined) continue;
    const registered = new Set(entry.files.map((file) => file.outputName));

    if (deployment.text === null) {
      fail(
        deployment.source_path,
        `station reference map: ${deployment.skill} is configured for ${deployment.skill_path} but its SKILL.md could not be read. Run \`prospec agent sync\` from a matching prospec version.`,
      );
      continue;
    }

    const prose = parseSkillReferenceProse(deployment.text);
    if (prose.unclosedFence) {
      fail(
        deployment.source_path,
        'station reference map: the deployed instructions leave a code fence open, so no load point in them can be located. Re-run `prospec agent sync`.',
      );
      continue;
    }
    for (const site of prose.duplicateSites) {
      fail(
        deployment.source_path,
        `station reference map: heading path "${site}" occurs more than once, so a citation under it cannot be attributed to one load point.`,
      );
    }

    for (const use of entry.uses) {
      if (use.target.kind !== 'reference') continue;
      if (citesReferenceAt(prose, use.site, use.target.reference)) continue;
      fail(
        deployment.source_path,
        `station reference map: ${deployment.skill} no longer cites references/${use.target.reference} at "${use.site}" (load point ${use.id}). A citation elsewhere in the file does not satisfy this load point.`,
      );
    }

    for (const slot of entry.slots) {
      if (carriesTextAt(prose, slot.site, renderStationReferenceSlot(deployment.skill, slot.id))) continue;
      fail(
        deployment.source_path,
        `station reference map: the rendered map "${slot.id}" of ${deployment.skill} is missing or altered at "${slot.site}" — its purposes or conditions no longer match the registry.`,
      );
    }

    for (const cited of citedReferences(prose)) {
      if (registered.has(cited)) continue;
      fail(
        deployment.source_path,
        `station reference map: ${deployment.skill} cites references/${cited}, which the registry does not declare for it.`,
      );
    }

    const deployed = new Set(deployment.references);
    for (const file of entry.files) {
      if (deployed.has(file.outputName)) continue;
      fail(
        `${deployment.skill_path}/${deployment.skill}/references/${file.outputName}`,
        `station reference map: ${file.outputName} is registered for ${deployment.skill} but is not deployed under ${deployment.skill_path}. Run \`prospec agent sync\`.`,
      );
    }
    for (const name of deployment.references) {
      if (registered.has(name)) continue;
      fail(
        `${deployment.skill_path}/${deployment.skill}/references/${name}`,
        `station reference map: ${name} is deployed under ${deployment.skill} but no load point claims it. Remove the stale file, or declare its load point in the registry.`,
      );
    }
  }
  const result = outcome('skill-reference-map', findings);
  const unreadable = Object.entries(src.unreadableRoots);
  if (unreadable.length > 0) {
    const reason = `source unavailable: ${unreadable.map(([root, why]) => `${root} (${why})`).join('; ')}`;
    // Preserve proven failures; otherwise the unassessed host prevents PASS.
    if (result.result.status !== 'fail') return skipped('skill-reference-map', reason);
    result.result.reason = reason;
  }
  return result;
}

/** Run all evaluators and assemble a schema-validated, deterministically ordered report. */
export function runChecks(inputs: DriftCheckInputs): DriftReport {
  const outcomes: Record<DriftCheckId, CheckOutcome> = {
    'req-references': evaluateReqReferences(inputs.reqDefinitions, inputs.reqReferences),
    'file-paths': evaluateFilePaths(inputs.links),
    'import-direction': evaluateImportDirection(inputs.importEdges, inputs.dependencyRules),
    'knowledge-health': evaluateKnowledgeHealth(inputs.timestamps),
    'task-completion': evaluateTaskCompletion(inputs.tasks),
    'dangling-prefix': evaluateDanglingPrefix(inputs.featureMapGovernance),
    'feature-modules': evaluateFeatureModules(inputs.featureMapGovernance),
    'mcp-readme-counts': evaluateMcpReadmeCounts(inputs.mcpReadmeCounts),
    'review-provenance': evaluateReviewProvenance(inputs.reviewProvenance),
    'metadata-completeness': evaluateMetadataCompleteness(inputs.metadataCompleteness),
    'knowledge-size': evaluateKnowledgeSize(inputs.knowledgeSize),
    'test-provenance': evaluateTestProvenance(inputs.testProvenance),
    'constitution-severity': evaluateConstitutionSeverity(inputs.constitutionRules),
    'artifact-language': evaluateArtifactLanguage(inputs.artifactLanguage),
    'spec-counters': evaluateSpecCounters(inputs.specCounters),
    'delta-spec-provenance': evaluateDeltaSpecProvenance(inputs.deltaSpecProvenance),
    'unjustified-budget-override': evaluateBudgetOverrides(inputs.budgetOverrides),
    'canonical-doc-drift': evaluateCanonicalDocDrift(inputs.canonicalDocDrift),
    'delta-spec-landing-fidelity': evaluateDeltaSpecLandingFidelity(inputs.deltaSpecLandingFidelity),
    'req-id-uniqueness': evaluateReqIdUniqueness(inputs.reqIdUniqueness),
    'language-policy-drift': evaluateLanguagePolicyDrift(inputs.languagePolicyDrift),
    'skill-reference-map': evaluateSkillReferenceMap(inputs.skillReferenceMap),
    'unsupported-module-path': evaluateUnsupportedModulePaths(inputs.unsupportedModulePaths),
  };
  const checks = DRIFT_CHECK_IDS.map((id) => outcomes[id].result);
  const findings = DRIFT_CHECK_IDS.flatMap((id) => outcomes[id].findings).sort(compareFindings);
  const report: DriftReport = {
    version: DRIFT_REPORT_VERSION,
    generated_at: inputs.generatedAt,
    ...(outcomes['test-provenance'].testEvidence ? { test_evidence: outcomes['test-provenance'].testEvidence } : {}),
    structural: {
      checks,
      findings,
      knowledge_health: outcomes['knowledge-health'].knowledgeHealth,
      constitution: outcomes['constitution-severity'].constitution,
    },
    semantic: {
      status: 'not-checked',
      note: 'Semantic spec↔code consistency is prospec-review territory — never graded here.',
    },
    summary: {
      fail_count: checks.filter((c) => c.status === 'fail').length,
      warn_count: checks.filter((c) => c.status === 'warn').length,
      skipped_count: checks.filter((c) => c.status === 'skipped').length,
    },
  };
  const parsed = DriftReportSchema.safeParse(report);
  if (!parsed.success) {
    throw new DriftReportInvalid(
      DRIFT_REPORT_FILENAME,
      parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    );
  }
  return parsed.data;
}

/**
 * `subjects` — for a `change`-scoped check, the change names the collector
 * actually enumerated, so a per-change gate can tell "no finding for X" (pass)
 * from "X was never looked at" (unprovable). Repository-scoped checks pass none.
 */
function outcome(
  id: DriftCheckId,
  findings: DriftFinding[],
  subjects?: string[],
  subjectSkips?: Record<string, string>,
): CheckOutcome {
  const hasFail = findings.some((f) => f.severity === 'fail');
  const status = hasFail ? 'fail' : findings.length > 0 ? 'warn' : 'pass';
  const skips = subjectSkips !== undefined && Object.keys(subjectSkips).length > 0 ? { subject_skips: subjectSkips } : {};
  return { result: { id, status, ...(subjects === undefined ? {} : { subjects }), ...skips }, findings };
}

function skipped(id: DriftCheckId, reason: string, subjects?: string[]): CheckOutcome {
  return {
    result: { id, status: 'skipped', reason, ...(subjects === undefined ? {} : { subjects }) },
    findings: [],
  };
}

// codepoint order, NOT localeCompare — ICU collation varies per environment
// and would break cross-machine report byte-identity
function byCodepoint(x: string, y: string): number {
  return x < y ? -1 : x > y ? 1 : 0;
}

function compareFindings(a: DriftFinding, b: DriftFinding): number {
  return (
    byCodepoint(a.check, b.check) ||
    byCodepoint(a.source_path, b.source_path) ||
    (a.line ?? 0) - (b.line ?? 0) ||
    byCodepoint(a.detail, b.detail)
  );
}
