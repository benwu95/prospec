import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, lstatSync, rmSync, statSync, readlinkSync, realpathSync, utimesSync, type Dirent } from 'node:fs';
import { execFileSync, type ExecFileSyncOptions } from 'node:child_process';
import { createHash } from 'node:crypto';
import os from 'node:os';
import type { HistoricalTree } from './git-tree-inputs.js';
import { acceptedInputs, archiveFileAt, type ArchiveInputs, type ArchiveInputSet } from './archive-inputs.js';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { scanDirSync, filterConventions } from './scanner.js';
import { createProjectFileSelector } from './project-files.js';
import { inventoryFileSource } from './project-files-adapters.js';
import { probeGitWorkTree } from './git-prerequisite.js';
import { parseYaml } from './yaml-utils.js';
import { parseDocument, isMap, isScalar } from 'yaml';
import { readEvidenceIdentity, recognizedEvidenceScope } from '../types/evidence-scope.js';
import { inEvidenceScope, DEFAULT_BASE_DIR, DEFAULT_KNOWLEDGE_TOKEN_BUDGET, KNOWLEDGE_SIZE_RULES, isShippedBudgetField, overBudgetUnits, type ShippedBudgetField } from '../types/config.js';
import { withoutFencedBlocks } from './markdown-fences.js';
import { conversionPaths, gitConfigEnv, GIT_READ_TIMEOUT_MS, PATHSPEC_ENV, gitRead, gitReadOptional, gitReadRecords, fixedGitEnv, hiddenIndexShape, parseIndexRecord, readIndexEntries } from './git-read.js';
import { moduleSourceDigest, type SourceDigestEntry } from './source-digest.js';
import { mergeContent } from './content-merger.js';
import { ARCHIVE_NATIVE_GLOB, ABANDONED_NATIVE_GLOB, compareLanguagePolicy, type LanguagePolicyComparison } from './language-policy.js';
import type { LanguageScope } from '../types/constitution.js';
import { parseConstitutionRules } from './constitution-parser.js';
import { defaultExecutableProbe, unspawnableReason, tokenizeCommand, type ExecutableProbe } from './test-runner.js';
import { parseTaskLine, type TaskKind } from './task-markers.js';
import {
  indexSpec,
  matchReqHeading,
  readSpecCounters,
  REQ_ID_SOURCE,
  retiredReqIds,
  type SpecContent,
} from './spec-headings.js';
import { stripTrailingCr } from './text-lines.js';
import {
  classifyRoutingResolution,
  declaredDrops,
  emptyLandingBlock,
  extractDeltaBlock,
  iterateDeltaEntries,
  type Bullet,
  type EmptyLandingBlock,
  type RoutingResolution,
} from './landing-fidelity.js';
import { buildReqHomeIndex } from './spec-read.js';
import {
  ARCHIVED_EXCLUDES,
  classifyModulePathSpec,
  pathspecCovers,
  gitPathspec,
  gitPathspecs,
  isContainedPath,
  isSafeResourceName,
  listFeatureSpecs,
  loadFeatureMap,
  loadFeatureSpecContent,
  projectRelativePath,
  readContained,
  readContainedText,
  readIndex,
  readModuleMapRaw,
  readModuleReadme,
  type ModulePathRefusal,
  type ModulePathSpec,
} from './knowledge-reader.js';
import { estimateTokens } from './token-accounting.js';
import { type ConstitutionRuleEntry, type KnowledgeSizeRatchetCause } from '../types/drift-report.js';
import { ModuleMapSchema, type ModuleMap } from '../types/module-map.js';
import type { FeatureMap } from '../types/feature-map.js';
import { CHANGE_REVIEW_FINGERPRINT_VERSION, CHANGE_TEST_FINGERPRINT_VERSION, CHANGE_EVIDENCE_SCOPE, FINGERPRINT_VERSION, EVIDENCE_SCOPE, TEST_FINGERPRINT_VERSION, TEST_EVIDENCE_SCOPE, type TestEvidenceIdentity, type KnowledgeTestPolicy, type RecordedTestTier } from '../types/change.js';
import type { TestEvidenceFacts } from '../types/station.js';
import { readChangeMetadata } from './change-metadata.js';
import { PrerequisiteError } from '../types/errors.js';
import type { InputSnapshot, TestInputState, EvidenceStates, ChangeEvidenceStates, SourceInventory } from '../types/drift-report.js';
import { resolveBasePaths, resolveTestEvidencePolicy, resolveTestEvidenceSettings } from './config.js';
import { nonDirectoryAncestor, type AncestorKind } from './fs-utils.js';
import { AGENT_CONFIGS, SKILL_DEFINITIONS } from '../types/skill.js';
import type { KnowledgeSizeBudget, KnowledgeSizeKind, ProspecConfig } from '../types/config.js';
import { CANONICAL_INIT_DOCS } from '../types/conventions.js';

/**
 * The init-doc rendering surface `collectCanonicalDocDrift` needs. Injected by
 * the caller (which `await import`s `./init-docs.js`) so this module — loaded on
 * nearly every read path via `computeChangeDigest` — never statically pulls the
 * Handlebars template chain (`init-docs → template → handlebars`).
 */
export type InitDocRenderer = Pick<
  typeof import('./init-docs.js'),
  'buildInitDocContexts' | 'renderInitDoc' | 'resolveInitDocLocation'
>;

/**
 * Drift source collectors — ALL filesystem/git I/O for `prospec check`
 * lives here. Collectors emit plain data; the evaluators in
 * drift-checker.ts are pure functions over these structures, which is
 * what keeps the check deterministic and unit-testable.
 *
 * Unavailable sources are reported as { available: false, reason } so the
 * evaluators can mark the corresponding check `skipped` — never a silent
 * pass (REQ-LIB-014..016).
 */

/** Every REQ id MENTION in prose — the heading matcher's sibling, built from the
 *  same single-sourced id shape (`REQ_ID_SOURCE`) so a reference and a definition
 *  can never disagree about what an id looks like. Own instance: `/g` carries
 *  `lastIndex`, which a shared one would leak between callers. */
const REQ_ID_PATTERN = new RegExp(REQ_ID_SOURCE, 'g');

// Archived exclusion is single-sourced in knowledge-reader.ts so the MCP
// spec listing and this check can never drift apart (REQ-MCP-003).

export interface ReqDefinitionIndex {
  available: boolean;
  reason?: string;
  ids: string[];
  /** Ids retired as Deprecated bullets — resolvable by a reference, never a
   *  definition. Absent means no retired entries. */
  retired?: string[];
}

export interface ReqReference {
  id: string;
  source_path: string;
  line: number;
}

export interface LinkReference {
  raw_target: string;
  resolved_path: string;
  exists: boolean;
  source_path: string;
  line: number;
}

export interface LinkSource {
  available: boolean;
  reason?: string;
  links: LinkReference[];
}

export interface ImportEdge {
  from_path: string;
  from_module: string;
  to_module: string;
  specifier: string;
  line: number;
}

export interface ImportEdgeSource {
  available: boolean;
  reason?: string;
  edges: ImportEdge[];
}

export interface ModuleTimestamps {
  name: string;
  readme_path: string;
  readme_exists: boolean;
  last_src_commit: string | null;
  last_readme_commit: string | null;
  /** Newest commit across the module's sub-module `.md` siblings; null when it has none. */
  last_sub_module_commit: string | null;
  /** The module's declared `last_verified` (module-map.yaml); null when it declares none. */
  last_verified: string | null;
  /** The freshness facts (REQ-LIB-015): the `source_digest` module-map.yaml records, the
   *  digest of the current source, and why that one could not be computed. */
  source: { recorded: string | null; current: string | null; reason?: string };
}

export interface GitTimestampSource {
  available: boolean;
  reason?: string;
  modules: ModuleTimestamps[];
}

export interface McpReadmeCountClaim {
  module: string;
  readme_path: string;
  line: number;
  /** The counted noun as written in the README (e.g. "resources", "tools"). */
  noun: string;
  /** Repo-relative source file the claim names. */
  source_path: string;
  claimed: number;
  actual: number;
}

export interface McpReadmeCountSource {
  available: boolean;
  reason?: string;
  claims: McpReadmeCountClaim[];
}

/** What the size ratchet measured for one over-budget, ratchet-governed item:
 *  its size at the merge-base (`null` = absent there), or why it was not ratcheted. */
export type KnowledgeSizeItemRatchet =
  | { base: { tokens: number; lines: number } | null }
  | { skipped: string };

export interface KnowledgeSizeItem {
  /** repo-relative path of the measured knowledge file */
  source_path: string;
  kind: KnowledgeSizeKind;
  tokens: number;
  lines: number;
  /** present only while `knowledge.size_ratchet` is resolved, and only for an
   *  over-budget item whose kind the ratchet governs */
  ratchet?: KnowledgeSizeItemRatchet;
  /** the file measured with every carriage return removed — present only when its text
   *  holds one. The ratchet compares this with the equally normalized merge-base text, so
   *  line endings never decide growth; `tokens`/`lines` stay the reported measurement. */
  lf_measure?: { tokens: number; lines: number };
}

/** `knowledge.size_ratchet` as the collector resolved it (REQ-LIB-111); absent = not configured. */
export type KnowledgeSizeRatchet =
  | { status: 'resolved'; base_ref: string; merge_base: string }
  | { status: 'unresolvable'; cause: KnowledgeSizeRatchetCause; base_ref?: string; reason: string };

export interface KnowledgeSizeSource {
  available: boolean;
  reason?: string;
  budget: KnowledgeSizeBudget;
  items: KnowledgeSizeItem[];
  ratchet?: KnowledgeSizeRatchet;
}

export interface BudgetOverride {
  key: keyof KnowledgeSizeBudget;
  value: number;
  defaultValue: number;
  hasComment: boolean;
  line: number;
}

/** A shipped budget key written into `token_budget` — parsed away by the schema, binding nothing. */
export interface IneffectiveBudgetKey {
  key: ShippedBudgetField;
  line: number;
}

export interface BudgetOverrideSource {
  available: boolean;
  reason?: string;
  source_path: string;
  overrides: BudgetOverride[];
  ineffective: IneffectiveBudgetKey[];
}

/** A module path or generated-artifact pattern the source digest refuses (REQ-LIB-107). */
export interface UnsupportedModulePath {
  /** The module that declares it, or `knowledge.generated_artifacts`. */
  owner: string;
  /** The path exactly as written. */
  path: string;
  reason: ModulePathRefusal;
  hint: string;
  /** Repo-relative file the path is written in. */
  source_path: string;
}

export interface UnsupportedModulePathSource {
  available: boolean;
  reason?: string;
  paths: UnsupportedModulePath[];
}

export interface CanonicalDocDriftItem {
  /** Repo-relative path of the checked document. */
  source_path: string;
  /** Whether the on-disk content matches the template-rendered content exactly (CRLF normalized). */
  matches: boolean;
}

export interface CanonicalDocDriftSource {
  available: boolean;
  reason?: string;
  docs: CanonicalDocDriftItem[];
}

export type { TaskKind } from './task-markers.js';

export interface TaskItem {
  checked: boolean;
  kind: TaskKind;
  text: string;
  line: number;
}

export interface TaskSource {
  available: boolean;
  reason?: string;
  changes: Array<{ name: string; tasks_path: string; tasks: TaskItem[] }>;
}

export interface ReviewProvenanceChange {
  scoped?: TestInputState;
  scope_changed?: boolean;
  name: string;
  /** repo-relative metadata.yaml path (finding anchor). */
  source_path: string;
  status: string;
  scale: string;
  /** digest recorded by `--record-review`; null when never reviewed. */
  recorded_digest: string | null;
  version_supported?: boolean;
  /** True when `backfill-draft.md` sits beside the metadata — the backfill
   *  exemption keys on this, not on the hand-editable `scale`, exactly like
   *  test-provenance (issue #103 aligned the two). */
  backfill_draft_present: boolean;
}

export interface ReviewProvenanceSource {
  available: boolean;
  reason?: string;
  /** Shared fingerprint when the change has no scoped capture. */
  current_digest: string | null;
  /** Git cleanliness over snapshot scope, diagnostic only; never evidence identity. */
  working_tree_clean: boolean | null;
  changes: ReviewProvenanceChange[];
}

export interface DeltaSpecProvenanceChange {
  name: string;
  /** repo-relative metadata.yaml path (finding anchor). */
  source_path: string;
  status: string;
  scale: string;
  /** digest recorded by `--record-review`; null when never recorded. */
  recorded_digest: string | null;
  /** Fingerprint of THIS change's delta-spec right now; null when absent or
   *  unreadable — which of the two is told apart by `delta_spec_present`, so an
   *  unreadable file can never be mistaken for a scale that carries none. */
  current_digest: string | null;
  /** False for a scale with no delta-spec (quick) — that change is skipped, never
   *  read as agreement. */
  delta_spec_present: boolean;
  /** True when `backfill-draft.md` sits beside the metadata. A proven backfill is
   *  exempt from review, so `--record-review` never runs for one and no baseline
   *  can exist — without this exemption the gate would make every backfill
   *  permanently unarchivable. Keyed on the draft, not the hand-editable `scale`,
   *  exactly like the other two provenance gates. */
  backfill_draft_present: boolean;
}

/** Each change hashes its own `delta-spec.md` regardless of evidence scope. */
export interface DeltaSpecProvenanceSource {
  available: boolean;
  reason?: string;
  changes: DeltaSpecProvenanceChange[];
}

/** Required metadata fields a well-formed change carries — checked for presence
 *  (non-empty), stricter than ChangeMetadataSchema (which makes `scale` optional). */
export const REQUIRED_METADATA_FIELDS = ['name', 'created_at', 'status', 'scale'] as const;

/** Statuses at/after which a prospec-verify S/A grade must be recorded. */
const GRADED_STATUSES = new Set(['verified', 'archived']);

export interface MetadataCompletenessChange {
  name: string;
  /** repo-relative metadata.yaml path (finding anchor). */
  source_path: string;
  status: string;
  /** subset of REQUIRED_METADATA_FIELDS absent or empty in metadata.yaml. */
  missing_fields: string[];
  /** true when status is verified/archived but quality_log has no S/A verify grade. */
  missing_verify_grade: boolean;
}

export interface MetadataCompletenessSource {
  available: boolean;
  reason?: string;
  changes: MetadataCompletenessChange[];
}

export interface TestProvenanceChange {
  scoped?: TestInputState;
  name: string;
  /** repo-relative metadata.yaml path (finding anchor). */
  source_path: string;
  status: string;
  scale: string;
  /** digest recorded by `--record-tests`; null when no run was ever recorded. */
  recorded_digest: string | null;
  /** `test_provenance.attempt_id` — the attempt the durable record certifies. */
  recorded_attempt_id?: string;
  /** Non-full tiers only (REQ-TYPES-120); absent reads as full. */
  recorded_tier?: Exclude<RecordedTestTier, 'full'>;
  attempt_tier?: Exclude<RecordedTestTier, 'full'>;
  version_supported?: boolean;
  recorded_identity?: TestEvidenceIdentity;
  recorded_date?: string;
  attempt_identity?: TestEvidenceIdentity;
  attempt_date?: string;
  attempt_id?: string;
  attempt_outcome?: string;
  attempt_before_digest?: string;
  attempt_after_digest?: string;
  attempt_command?: string;
  attempt_reason?: string;
  attempt_signal?: string;
  attempt_exit_code?: number;
  /** exit code of the recorded run; null when absent or not a number. */
  recorded_exit_code: number | null;
  /** the recorded command, for a finding that has to name what failed. */
  recorded_command: string;
  /** True when `backfill-draft.md` sits beside the metadata — proof the change
   *  came through `prospec-promote-backfill` and really does record pre-existing
   *  code. `scale` alone is hand-editable, so the backfill relaxation is gated on
   *  this, exactly as the verify skill's Entry Gate requires. */
  backfill_draft_present: boolean;
}

export interface TestProvenanceSource {
  current_identity?: TestEvidenceIdentity;
  /** The test input state allows full-run reuse (REQ-TYPES-121). */
  full_run_reuse?: true;
  current_command?: string | null;
  snapshot_reason?: string;
  available: boolean;
  reason?: string;
  /** Why the test command cannot run on this machine (unset / unspawnable shim),
   *  or null when it can. A fact about THIS machine, deliberately NOT source-level
   *  unavailability: recorded runs are still enumerated so a recorded non-zero
   *  exit is never suppressed by an unresolvable command (issue #103). */
  command_unavailable_reason: string | null;
  /** Shared fingerprint when the change has no scoped capture. */
  current_digest: string | null;
  /** Whether the working tree is clean in the digest scope — the same whole-tree
   *  signal review-provenance carries, `null` when unknown. A stale finding reads
   *  `true` as "commit-induced, re-record" and `false`/`null` as "code changed". */
  working_tree_clean: boolean | null;
  changes: TestProvenanceChange[];
}

export interface ConstitutionRuleSource {
  available: boolean;
  reason?: string;
  /** repo-relative CONSTITUTION.md path (finding anchor). */
  source_path: string;
  rules: ConstitutionRuleEntry[];
}

/** Collect defined REQ ids from feature spec headings (deprecated ~~REQ~~ included),
 *  and apart from them the ids retired as Deprecated bullets. */
export function collectReqDefinitions(featuresDir: string): ReqDefinitionIndex {
  if (!existsSync(featuresDir)) {
    return { available: false, reason: `source unavailable: ${featuresDir} not found`, ids: [] };
  }
  const features = listFeatureSpecs(featuresDir);
  if (features.length === 0) {
    return { available: false, reason: `source unavailable: no feature specs in ${featuresDir}`, ids: [] };
  }
  const ids = new Set<string>();
  const retired = new Set<string>();
  for (const feature of features) {
    // Assemble main + `features/{feature}/` slices, so a REQ defined only in a
    // slice still registers here — otherwise its own heading, scanned as a
    // reference, would resolve to no definition and FAIL req-references.
    const loaded = loadFeatureSpecContent(featuresDir, feature);
    if (loaded === null) continue;
    // The same index the narrow REQ-scoped read is built on, so a change to what
    // counts as a definition reaches this inventory and that read together.
    // A struck id is still DEFINED — this index answers "does this REQ exist
    // anywhere", so a reference to a deprecated REQ is not a dangling one.
    for (const req of indexSpec(loaded.specContent, { includeStruck: true }).requirements) ids.add(req.id);
    for (const id of retiredReqIds(loaded.specContent)) retired.add(id);
  }
  return { available: true, ids: [...ids].sort(), retired: [...retired].sort() };
}

/** One definition site of a REQ id (heading location). */
export interface ReqIdDefinition {
  feature: string;
  /** repo-relative path of the main or slice file the heading lives in. */
  source_path: string;
  /** 1-based line of the heading within that file. */
  line: number;
}

export interface ReqIdUniquenessSource {
  available: boolean;
  reason?: string;
  /** reqId → every place it is defined as a heading (main + slices, all features). */
  definitions: Map<string, ReqIdDefinition[]>;
}

/**
 * Collect every REQ id's definition site(s), so the `req-id-uniqueness` check can
 * flag an id defined in more than one place. Reuses the same `indexSpec` walk as
 * `collectReqDefinitions` (slices grouped with their parent feature, struck ids
 * included), but keeps each definition's path + line so the finding can name it —
 * `buildReqHomeIndex` gives only feature slugs and cannot. A REQ defined once (in
 * main OR one slice) yields one site; the check flags ids with two or more.
 */
export function collectReqIdUniqueness(featuresDir: string, cwd: string): ReqIdUniquenessSource {
  if (!existsSync(featuresDir)) {
    return { available: false, reason: `source unavailable: ${featuresDir} not found`, definitions: new Map() };
  }
  const features = listFeatureSpecs(featuresDir);
  if (features.length === 0) {
    return {
      available: false,
      reason: `source unavailable: no feature specs in ${featuresDir}`,
      definitions: new Map(),
    };
  }
  const definitions = new Map<string, ReqIdDefinition[]>();
  for (const feature of features) {
    const loaded = loadFeatureSpecContent(featuresDir, feature);
    if (loaded === null) continue;
    const { specContent, mainFile } = loaded;
    const isMulti = typeof specContent !== 'string';
    for (const req of indexSpec(specContent, { includeStruck: true }).requirements) {
      // `start` is the offset within the content indexSpec walked for this
      // requirement — the slice's content if it lives in a slice, else main.
      const content = req.slice
        ? (isMulti ? ((specContent as { slices: Record<string, string> }).slices[req.slice] ?? '') : '')
        : (isMulti ? (specContent as { main: string }).main : (specContent as string));
      const line = content.slice(0, req.start).split('\n').length;
      const filePath = req.slice ? path.join(featuresDir, feature, `${req.slice}.md`) : mainFile;
      const entry: ReqIdDefinition = {
        feature,
        source_path: path.relative(cwd, filePath).replace(/\\/g, '/'),
        line,
      };
      const list = definitions.get(req.id);
      if (list) list.push(entry);
      else definitions.set(req.id, [entry]);
    }
  }
  return { available: true, definitions };
}

/** One feature spec's declared counters beside the counts its body yields. */
export interface SpecCounterClaim {
  /** repo-relative spec path. */
  source_path: string;
  /** Canonical slug = filename without `.md`. */
  feature: string;
  declared: { story_count: number | null; req_count: number | null };
  actual: { story_count: number; req_count: number };
}

export interface SpecCounterSource {
  available: boolean;
  reason?: string;
  specs: SpecCounterClaim[];
}

/**
 * Collect each active feature spec's frontmatter counters against its own body
 * (REQ-LIB-042). The derivation is `readSpecCounters` — the same function
 * `archive finalize` writes with, so the check cannot police a rule the writer
 * does not follow.
 *
 * Absent directory / no specs → unavailable, so the check skips rather than
 * passing vacuously. An unreadable enumerated file costs its own line, never the
 * run (`readTextOrSkip`), and a file without frontmatter is not a spec.
 */
export function collectSpecCounters(featuresDir: string, cwd: string): SpecCounterSource {
  if (!existsSync(featuresDir)) {
    return { available: false, reason: `source unavailable: ${featuresDir} not found`, specs: [] };
  }
  const features = listFeatureSpecs(featuresDir);
  if (features.length === 0) {
    return {
      available: false,
      reason: `source unavailable: no feature specs in ${featuresDir}`,
      specs: [],
    };
  }
  const specs: SpecCounterClaim[] = [];
  for (const feature of features) {
    // Assemble main + slices, so a sliced spec's body-derived counts sum every
    // slice — genuinely matching what `archive finalize` writes, rather than the
    // main file alone.
    const loaded = loadFeatureSpecContent(featuresDir, feature);
    if (loaded === null) continue;
    const counters = readSpecCounters(loaded.specContent);
    if (counters === null) continue;
    specs.push({
      source_path: path.relative(cwd, loaded.mainFile).replace(/\\/g, '/'),
      feature,
      declared: counters.declared,
      actual: counters.actual,
    });
  }
  // Files existed but none of them yielded counters (unreadable, or no
  // frontmatter at all) — a sample of zero is not a clean bill of health. Saying
  // `available: true` here reported PASS over nothing checked.
  if (specs.length === 0) {
    return {
      available: false,
      reason: `source unavailable: no feature spec in ${featuresDir} could be parsed (frontmatter missing or unreadable)`,
      specs: [],
    };
  }
  return { available: true, specs };
}

/** Collect every REQ id mention in markdown under the given roots. */
export function collectReqReferences(roots: string[], cwd: string, archive?: ArchiveInputSet): ReqReference[] {
  const refs: ReqReference[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    for (const { file, relPath } of markdownFiles(root, cwd)) {
      if (seen.has(file)) continue;
      seen.add(file);
      const bytes = archive && archiveFileAt(archive, relPath);
      const body = bytes === undefined ? readTextOrSkip(file) : bytes?.toString('utf8') ?? null;
      if (body === null) continue;
      const lines = withoutFencedBlocks(body.split('\n'));
      lines.forEach((text, i) => {
        for (const m of text.matchAll(REQ_ID_PATTERN)) {
          refs.push({ id: m[0], source_path: relPath, line: i + 1 });
        }
      });
    }
  }
  return refs;
}

/** Collect relative markdown link targets and their on-disk existence. */
export function collectMarkdownLinks(roots: string[], cwd: string, archive?: ArchiveInputSet): LinkSource {
  const existingRoots = roots.filter((r) => existsSync(path.resolve(cwd, r)));
  if (existingRoots.length === 0) {
    return {
      available: false,
      reason: 'source unavailable: no markdown roots (specs/knowledge/base dir) found',
      links: [],
    };
  }
  // `<...>` targets allow spaces; plain targets allow one balanced paren level
  // so `design (v2).md` style names do not truncate at the first `)`.
  const linkPattern = /\[[^\]]*\]\(<([^>]+)>\)|\[[^\]]*\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;
  const links: LinkReference[] = [];
  const seen = new Set<string>();
  for (const root of existingRoots) {
    for (const { file, relPath } of markdownFiles(root, cwd)) {
      if (seen.has(file)) continue;
      seen.add(file);
      const bytes = archive && archiveFileAt(archive, relPath);
      const body = bytes === undefined ? readTextOrSkip(file) : bytes?.toString('utf8') ?? null;
      if (body === null) continue;
      const lines = withoutFencedBlocks(body.split('\n'));
      lines.forEach((text, i) => {
        for (const m of text.matchAll(linkPattern)) {
          const raw = m[1] ?? m[2];
          if (raw === undefined || !isCheckableLink(raw)) continue;
          let target = raw.replace(/[#?].*$/, '');
          if (target === '') continue;
          try {
            target = decodeURI(target);
          } catch {
            // keep the raw target — a malformed escape is still a checkable string
          }
          const resolved = path
            .normalize(path.join(path.dirname(relPath), target))
            .replace(/\\/g, '/');
          const abs = path.resolve(cwd, resolved);
          // never probe outside the repo — a `../..` link must not become a
          // filesystem-existence oracle in reports or PR comments
          if (path.relative(cwd, abs).startsWith('..')) continue;
          links.push({
            raw_target: raw,
            resolved_path: resolved,
            // existence is resolved through symlinks: an in-repo link that
            // lexically stays inside cwd but physically points outside must
            // not leak the outside file's existence (same containment
            // invariant as knowledge-reader's content reads)
            exists: existsContained(abs, cwd),
            source_path: relPath,
            line: i + 1,
          });
        }
      });
    }
  }
  return { available: true, links };
}

/** Byte offsets of every `\n` in `content`, ascending — the index for line lookups. */
function buildNewlineOffsets(content: string): number[] {
  const offsets: number[] = [];
  for (let i = content.indexOf('\n'); i !== -1; i = content.indexOf('\n', i + 1)) {
    offsets.push(i);
  }
  return offsets;
}

/** 1-based line number of `offset`, equivalent to `content.slice(0, offset).split('\n').length`
 *  but O(log lines): the count of newlines strictly before `offset`, plus one. */
function lineNumberAt(newlineOffsets: number[], offset: number): number {
  let lo = 0;
  let hi = newlineOffsets.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((newlineOffsets[mid] as number) < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo + 1;
}

/**
 * Collect cross-module static import edges, attributed via module-map paths.
 * Deliberately JS/TS-only: it parses ES-module `import … from` / side-effect
 * imports. Other languages resolve imports through their own systems (package
 * roots, namespaces) a lightweight scan cannot follow, and each has a
 * purpose-built architecture linter (import-linter, deptrac, packwerk,
 * dependency-cruiser, go-arch-lint, …) that does it properly — so on a project
 * with no JS/TS source this reports honest `skipped`, never a vacuous PASS.
 */
export function collectImportEdges(
  cwd: string,
  moduleMap: ModuleMap,
  options: { inventory?: SourceInventory | Error; exclude?: readonly string[]; inWorkTree?: boolean } = {},
): ImportEdgeSource {
  if (!(options.inWorkTree ?? (probeGitWorkTree(cwd).state === 'work-tree'))) {
    return { available: false, reason: 'source unavailable: import-direction requires a git work tree and its index', edges: [] };
  }
  let inventory: SourceInventory;
  try { inventory = sharedInventory(cwd, options.inventory); } catch (error) {
    return { available: false, reason: `source inventory unavailable: ${error instanceof Error ? error.message : String(error)}`, edges: [] };
  }

  const toModule = moduleAttributor(moduleMap);
  // Whole-content matching so multi-line `import { … }\nfrom 'x'` statements are
  // caught. `from` is mandatory except for bare side-effect imports — otherwise
  // `export const X = './path'` string constants would register as edges. The
  // statement head is anchored to the start of a line (`^[ \t]*` + `m`) rather
  // than `(?:^|\n)\s*`: the old prefix let `\s*` re-enter at every newline, so a
  // file of `export … ;` statements drove super-linear backtracking (82ms → 6ms
  // on this repo). The captured edge set is identical — an import head always
  // begins its line.
  const importPattern =
    /^[ \t]*(?:(?:import|export)\s+[^;'"`]*?from\s*|import\s*)['"]([^'"]+)['"]/gm;
  const edges: ImportEdge[] = [];
  // One listing over every module's paths, each file attributed to its longest-prefix owner:
  // a file one module's paths list but another module owns (`**/seg` under `:(glob)` lists no
  // file beneath `seg/`, while attribution reads it as a directory segment) still emits its edges.
  const modulePaths = moduleMap.modules.flatMap((entry) => entry.paths).filter((raw) => {
    const spec = classifyModulePathSpec(raw, cwd);
    return spec.kind !== 'literal' || spec.rel !== '';
  });
  const listing = createProjectFileSelector(cwd, inventoryFileSource(cwd, inventory), options.exclude)
    .select({ modulePaths, keep: IMPORT_SCAN_FILE_RE });
  if (!listing.available) return { available: false, reason: listing.reason, edges: [] };
  if (listing.files.length === 0) {
    return {
      available: false,
      reason:
        "source unavailable: no JavaScript/TypeScript source under module paths (import-direction is JS/TS-only — use your language's import linter, e.g. import-linter / deptrac / packwerk, for others)",
      edges: [],
    };
  }
  for (const relPath of listing.files) {
    const fromModule = toModule(relPath);
    if (fromModule === null) continue;
    // blank block comments AND template-literal interiors (newlines kept) —
    // commented-out or string-embedded imports are not real edges
    const raw = readTextOrSkip(path.resolve(cwd, relPath));
    if (raw === null) continue;
    const content = raw
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
      .replace(/`(?:\\[\s\S]|[^\\`])*`/g, (c) => c.replace(/[^\n]/g, ' '));
    // One newline-offset table per file, so the line number of each match is a
    // binary search instead of re-slicing and re-splitting the whole prefix per
    // match (O(matches × length) → O(matches × log lines)).
    const newlineOffsets = buildNewlineOffsets(content);
    for (const m of content.matchAll(importPattern)) {
      const specifier = m[1];
      if (specifier === undefined || !specifier.startsWith('.')) continue;
      const resolved = path.normalize(path.join(path.dirname(relPath), specifier));
      const target = toModule(resolved);
      if (target === null || target === fromModule) continue;
      const matchOffset = (m.index ?? 0) + m[0].indexOf(specifier);
      edges.push({
        from_path: relPath,
        from_module: fromModule,
        to_module: target,
        specifier,
        line: lineNumberAt(newlineOffsets, matchOffset),
      });
    }
  }
  return { available: true, edges };
}

/** Collect per-module last-commit timestamps for sources and READMEs. */
export function collectGitTimestamps(
  cwd: string,
  moduleMap: ModuleMap,
  knowledgePath: string,
  generatedArtifacts: readonly string[],
  /** The one work-tree probe. Defaults to probing so any caller is correct;
   *  check.service shares its once-computed value so the whole run probes once. */
  inWorkTree: boolean = isGitWorkTree(cwd),
  /** The source-digest inputs (REQ-LIB-015, REQ-LIB-070): the Feature Specs directory to
   *  exclude, the snapshot's inventory when one exists, and the modules to report — the
   *  digests are still computed against the whole map. */
  options: { specsPath?: string; inventory?: SourceInventory | Error; subset?: ReadonlySet<string> } = {},
): GitTimestampSource {
  if (!inWorkTree) {
    return { available: false, reason: 'source unavailable: not a git repository', modules: [] };
  }
  let shallow = false;
  try {
    shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
      cwd,
      stdio: 'pipe',
      encoding: 'utf-8',
    }).trim() === 'true';
  } catch {
    // very old git without --is-shallow-repository — proceed with best effort
  }
  const digests = collectModuleDigests(cwd, moduleMap, {
    knowledgePath,
    specsPath: options.specsPath ?? path.resolve(cwd, DEFAULT_BASE_DIR, 'specs'),
    generatedArtifacts,
    ...(options.inventory === undefined ? {} : { inventory: options.inventory }),
    ...(options.subset === undefined ? {} : { subset: options.subset }),
  });

  // Each module's three path-groups ask git themselves (REQ-LIB-070): a merge whose sides
  // touch different files of a group, and a project in a repository subdirectory, are
  // answered exactly as `git log -1` answers them.
  interface PreparedModule {
    entry: ModuleMap['modules'][number];
    readmeRel: string;
    readmeExists: boolean;
    subModuleRels: string[];
  }
  const prepared: PreparedModule[] = [];

  for (const entry of moduleMap.modules) {
    if (options.subset !== undefined && !options.subset.has(entry.name)) continue;
    // a module name is one path segment, never a traversal — a crafted name
    // (e.g. "../../etc") must not turn health into an existence oracle for
    // files outside the repo (same guard as the MCP listing surface)
    if (!isSafeResourceName(entry.name)) continue;
    const readmeRel = path.join(
      path.relative(cwd, path.resolve(cwd, knowledgePath)),
      'modules',
      entry.name,
      'README.md',
    );
    const readmeExists = existsSync(path.resolve(cwd, readmeRel));
    const subModuleRels = moduleKnowledgeFiles(
      path.resolve(cwd, knowledgePath, 'modules'),
      entry.name,
    )
      .filter((file) => file !== 'README.md')
      .map((file) => path.join(path.dirname(readmeRel), file));

    prepared.push({ entry, readmeRel, readmeExists, subModuleRels });
  }
  // Generated artifacts carry code but no knowledge a README could describe, so
  // regenerating one must not move `last_src_commit` (REQ-LIB-039).
  const generatedExcludes = gitPathspecs(cwd, generatedArtifacts, true);
  const literal = (rel: string) => `:(literal)${rel.split(path.sep).join('/')}`;

  // Commit times no longer decide freshness (REQ-LIB-015): a shallow clone's boundary
  // times are fabricated and an unborn HEAD has none, so either — or any capture
  // failure — leaves them null while the digests still judge every module.
  type Times = { src: string | null; readme: string | null; sub: string | null };
  let times: Map<PreparedModule, Times> | null = null;
  if (!shallow) {
    try {
      times = new Map(prepared.map((pm) => [pm, {
        src: gitLastCommit(cwd, gitPathspecs(cwd, pm.entry.paths), generatedExcludes),
        readme: pm.readmeExists ? gitLastCommit(cwd, [literal(pm.readmeRel)]) : null,
        sub: pm.subModuleRels.length > 0 ? gitLastCommit(cwd, pm.subModuleRels.map(literal)) : null,
      }]));
    } catch {
      times = null;
    }
  }

  const modules: ModuleTimestamps[] = prepared.map((pm) => {
    const time = times?.get(pm);
    const current = digests.get(pm.entry.name) ?? { digest: null, reason: 'module was not digested' };
    return {
      name: pm.entry.name,
      readme_path: pm.readmeRel.replace(/\\/g, '/'),
      readme_exists: pm.readmeExists,
      last_src_commit: time?.src ?? null,
      last_readme_commit: time?.readme ?? null,
      last_sub_module_commit: time?.sub ?? null,
      last_verified: pm.entry.last_verified ?? null,
      source: {
        recorded: pm.entry.source_digest ?? null,
        current: current.digest,
        ...(current.reason === undefined ? {} : { reason: current.reason }),
      },
    };
  });
  return { available: true, modules };
}

/** Whitelisted MCP README count claims — a prose noun → the code call that realizes it. */
const MCP_README_COUNT_RULES: ReadonlyArray<{ noun: string; token: RegExp }> = [
  { noun: 'resources', token: /\bregisterResource\s*\(/ },
  { noun: 'tools', token: /\bregisterTool\s*\(/ },
];

// "… `src/foo.ts` … registers 6 resources + 2 tools …" — one README line naming
// a source file and declaring its resource (and optional tool) count.
const MCP_README_COUNT_CLAIM =
  /`(src\/[^`]+\.[cm]?tsx?)`[^\n]*?\bregisters\s+(\d+)\s+resources(?:\s*\+\s*(\d+)\s+tools)?/;

/**
 * Collect declared-vs-actual MCP count claims from module READMEs (REQ-LIB-020).
 * A README line stating "`src/x.ts` … registers N resources + M tools" is
 * checked against the actual registerResource/registerTool call count in that
 * file. Whitelist-driven (MCP_README_COUNT_RULES) — prose that does not match a
 * rule yields no claim, never a false finding. The named file missing yields no
 * claim (file-paths owns broken links). Counting strips comments so a
 * commented-out call is not counted. Scope is the MCP registration pattern only
 * (hence the `mcp-` check id) — root-README badges/inventory counts are not covered.
 */
export function collectMcpReadmeCounts(
  cwd: string,
  knowledgePath: string,
  moduleMap: ModuleMap,
): McpReadmeCountSource {
  const claims: McpReadmeCountClaim[] = [];
  const knowledgeRel = path.relative(cwd, path.resolve(cwd, knowledgePath));
  for (const entry of moduleMap.modules) {
    if (!isSafeResourceName(entry.name)) continue;
    const readme = readModuleReadme(knowledgePath, entry.name);
    if (readme === null) continue;
    const readmeRel = path
      .join(knowledgeRel, 'modules', entry.name, 'README.md')
      .replace(/\\/g, '/');
    // strip fenced examples first — a count claim inside a ``` block is illustrative,
    // not a live claim (same reason as collectReqReferences/collectMarkdownLinks)
    withoutFencedBlocks(readme.split('\n')).forEach((line, i) => {
      const m = MCP_README_COUNT_CLAIM.exec(line);
      if (m === null) return;
      const sourceRel = m[1]!;
      const code = readContainedFile(cwd, sourceRel);
      if (code === null) return;
      const declared = [{ noun: 'resources', claimed: Number(m[2]) }];
      if (m[3] !== undefined) declared.push({ noun: 'tools', claimed: Number(m[3]) });
      for (const { noun, claimed } of declared) {
        const rule = MCP_README_COUNT_RULES.find((r) => r.noun === noun);
        if (rule === undefined) continue;
        claims.push({
          module: entry.name,
          readme_path: readmeRel,
          line: i + 1,
          noun,
          source_path: sourceRel.replace(/\\/g, '/'),
          claimed,
          actual: countCalls(code, rule.token),
        });
      }
    });
  }
  return { available: true, claims };
}

/**
 * Collect token/line sizes of every knowledge file the progressive-loading budget
 * governs (REQ-LIB-027): `index.md` + each core convention (L1), every module
 * README and sub-module (L2), every Feature Spec and `product.md` (spec), the
 * load-on-demand governance files (demand-knowledge), and — only where the project
 * authors skills — each deployed `SKILL.md` and reference. Sizes come from the
 * deterministic `estimateTokens` (chars-per-token) so the check stays zero-LLM; the
 * pure evaluator compares them against `budget`. L0 (`AGENTS.md`/`CLAUDE.md`) is
 * agent-injected config, not a knowledge-base file, and is out of scope. The whole
 * check skips when the knowledge base is absent — never a fabricated pass. Module
 * READMEs are enumerated straight from `modules/` (no module-map needed: sizing
 * needs only the file, and the module name is its directory).
 */
export function collectKnowledgeSize(
  cwd: string,
  baseDir: string,
  knowledgePath: string,
  budget: KnowledgeSizeBudget,
  additionalCore: string[],
  /** `knowledge.size_ratchet` as written (unvalidated); `undefined` = ratchet off */
  ratchet: unknown,
  /** the work-tree fact the caller already probed for its other git collectors */
  inWorkTree: boolean,
): KnowledgeSizeSource {
  if (!existsSync(path.resolve(cwd, knowledgePath))) {
    return {
      available: false,
      reason: 'source unavailable: knowledge base not found',
      budget,
      items: [],
    };
  }
  const knowledgeRel = path.relative(cwd, path.resolve(cwd, knowledgePath)).replace(/\\/g, '/');
  const items: KnowledgeSizeItem[] = [];
  const measure = (relPath: string, kind: KnowledgeSizeKind, content: string | null): void => {
    if (content === null) return;
    const lf = content.includes('\r') ? content.replace(/\r/g, '') : null;
    items.push({
      source_path: relPath.replace(/\\/g, '/'),
      kind,
      tokens: estimateTokens(content),
      lines: countLines(content),
      ...(lf === null ? {} : { lf_measure: { tokens: estimateTokens(lf), lines: countLines(lf) } }),
    });
  };

  // L1 / demand-knowledge — index.md (via the canonical base-dir reader, so this
  // can never disagree with the services that write it) plus BOTH halves of the
  // convention split. The split is the one `filterConventions` call index.md's own
  // Conventions block is generated from, `additionalCore` included: a project that
  // promotes a file to `additional_core_conventions` has it listed under "Core
  // Conventions (L1)" in index.md, so grading it against the load-on-demand budget
  // — 10,000 instead of 1,800 — would silently exempt it from the budget its own
  // index.md declares. Load-on-demand conventions are deliberately NOT core: a file
  // read in slices has no business being graded against the per-file budget of a
  // document read whole (issue #135).
  measure(path.relative(cwd, path.resolve(cwd, baseDir, 'index.md')), 'l1', readIndex(baseDir));
  const { core, demand } = filterConventions(conventionFileNames(cwd, knowledgeRel), additionalCore);
  for (const [names, kind] of [[core, 'l1'], [demand, 'demand-knowledge']] as const) {
    for (const name of names) {
      const rel = path.join(knowledgeRel, name);
      measure(rel, kind, readContainedFile(cwd, rel));
    }
  }

  // L2 — every module README under modules/, plus each extracted sub-module
  // sibling: the conventions give a sub-module the SAME budget as a README, so
  // measuring only the README would let an extraction move knowledge out of the
  // budget's sight instead of making it smaller.
  // `existsSync` is not enough of a guard: `modules` being a FILE (ENOTDIR) or
  // unreadable (EACCES) makes `readdirSync` throw, and this collector is an
  // argument to `runChecks(...)` — the throw would take all fifteen verdicts.
  const modulesDir = path.resolve(cwd, knowledgePath, 'modules');
  for (const name of readdirNamesOrEmpty(modulesDir)) {
    if (!isSafeResourceName(name)) continue;
    for (const file of moduleKnowledgeFiles(modulesDir, name)) {
      const rel = path.join(knowledgeRel, 'modules', name, file);
      measure(
        rel,
        'l2',
        file === 'README.md' ? readModuleReadme(knowledgePath, name) : readContainedFile(cwd, rel),
      );
    }
  }

  // spec — product.md + every Feature Spec, RECURSIVELY: a spec sliced into
  // `features/{feature}/{slice}.md` must stay measured, or splitting an
  // over-budget spec would move it out of the budget's sight instead of making it
  // smaller (the same failure mode sub-module extraction had).
  const specsRel = path.relative(cwd, path.resolve(cwd, baseDir, 'specs')).replace(/\\/g, '/');
  const productRel = path.join(specsRel, 'product.md');
  measure(productRel, 'spec', readContainedFile(cwd, productRel));
  for (const rel of budgetedMarkdownFiles(cwd, path.join(specsRel, 'features'))) {
    measure(rel, 'spec', readContainedFile(cwd, rel));
  }

  // skill / reference — only where the project holds the skill template sources.
  // A project that merely consumes generated skills cannot act on such a finding,
  // and an unactionable WARN is the shape this check exists to avoid.
  if (existsSync(path.resolve(cwd, SKILL_TEMPLATE_SOURCE_DIR))) {
    for (const item of collectAuthoredSkillItems(cwd)) items.push(item);
  }

  if (ratchet === undefined) return { available: true, budget, items };
  return { available: true, budget, items, ratchet: applySizeRatchet(cwd, ratchet, inWorkTree, items, budget) };
}

/** The only tree-entry modes whose blob is the file's own text. A symlink (120000)
 *  stores its target, a tree (040000) or a gitlink (160000) is not a file at all —
 *  `cat-file --filters` would print the tree or the commit object, not the content. */
const REGULAR_BLOB_MODES: ReadonlySet<string> = new Set(['100644', '100755']);

/** Validate the unvalidated `knowledge.size_ratchet` value (the schema accepts any
 *  shape so a typo cannot fail every command that loads the config). */
function ratchetBaseRef(value: unknown): { base: string } | { reason: string; base_ref?: string } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { reason: '`knowledge.size_ratchet` must be a mapping with a `base` ref' };
  }
  const base = (value as { base?: unknown }).base;
  if (base === undefined) return { reason: '`knowledge.size_ratchet.base` is missing' };
  if (typeof base !== 'string') return { reason: '`knowledge.size_ratchet.base` must be a string' };
  if (base.trim() === '') return { reason: '`knowledge.size_ratchet.base` is empty' };
  // It reaches git's argv; a leading `-` would be parsed as an option.
  if (base.startsWith('-')) {
    return { reason: '`knowledge.size_ratchet.base` starts with `-`, which git would read as an option', base_ref: base };
  }
  return { base };
}

/** Whether any unit of the item (its raw measurement — the one its finding reports) is
 *  over budget, by the same predicate the evaluator grades with. */
function overAnyBudget(item: KnowledgeSizeItem, budget: KnowledgeSizeBudget): boolean {
  const over = overBudgetUnits(item.kind, budget, item);
  return over.tokens || over.lines;
}

/** Whether the file or ANY directory between `cwd` and it is a symlink. git stores a
 *  symlinked directory as one link blob, so a path through it has no tree entry at
 *  the merge-base — reading that as "absent" would fail an unchanged file. An
 *  unreadable segment counts as a symlink: the ratchet then skips the file (it keeps
 *  its warn) rather than guessing. */
function symlinkOnPath(cwd: string, rel: string): boolean {
  let current = cwd;
  for (const segment of rel.split('/')) {
    current = path.join(current, segment);
    try {
      if (lstatSync(current).isSymbolicLink()) return true;
    } catch {
      return true;
    }
  }
  return false;
}

/** Only exact paths are looked up afterwards: for a
 *  directory pathspec git may print its children instead of the directory itself. */
function ratchetTreeEntries(listing: string): Map<string, RecordedEntry> {
  const entries = new Map<string, RecordedEntry>();
  for (const record of listing.split('\0')) {
    if (record === '') continue;
    const entry = /^(\d{6}) (?:blob|tree|commit) ([a-f0-9]+)\t([\s\S]+)$/.exec(record);
    if (!entry) throw new Error('invalid Git tree record');
    entries.set(entry[3]!, { mode: entry[1]!, oid: entry[2]! });
  }
  return entries;
}

/**
 * Map each path to the path git records it under, on a repository whose
 * `core.ignorecase` is true: the working tree's spelling (a directory renamed only in
 * case) is not the tree's, and `ls-tree` matches pathspecs case-sensitively. One
 * case-insensitive index match is the path; more than one cannot be resolved; none
 * (untracked) keeps the working-tree path.
 */
function indexPathsIgnoringCase(cwd: string, paths: string[], limits: RatchetGitLimits): Map<string, string | { ambiguous: true }> {
  // readIndexEntries clears only the pathspec-mode
  // variables (GIT_*_PATHSPECS would silently reinterpret the magic) and keeps the caller's
  // repository selection (GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE) like every other ratchet read.
  const records = readIndexEntries(cwd, {
    ...limits, decoding: 'strict', pathspecs: paths.map((p) => `:(icase,literal)${p}`),
  });
  const byFolded = new Map<string, Set<string>>();
  for (const record of records) {
    const file = parseIndexRecord(record).file;
    const folded = file.toLowerCase();
    byFolded.set(folded, (byFolded.get(folded) ?? new Set()).add(file));
  }
  const resolved = new Map<string, string | { ambiguous: true }>();
  for (const p of paths) {
    const matches = byFolded.get(p.toLowerCase());
    if (matches === undefined) resolved.set(p, p);
    else if (matches.size === 1) resolved.set(p, [...matches][0]!);
    else resolved.set(p, { ambiguous: true });
  }
  return resolved;
}

type RatchetGitLimits = { timeout: number; killSignal: NodeJS.Signals };
type RatchetBlob = { item: KnowledgeSizeItem; lookup: string; oid: string };

function ratchetBlobSize(blob: Buffer): KnowledgeSizeItemRatchet {
  const lf = blob.toString('utf8').replace(/\r/g, '');
  return { base: { tokens: estimateTokens(lf), lines: countLines(lf) } };
}

function measureRatchetBatch(
  output: Buffer,
  blobs: readonly RatchetBlob[],
  measured: Map<KnowledgeSizeItem, KnowledgeSizeItemRatchet>,
): boolean {
  let offset = 0;
  for (const { item, oid } of blobs) {
    const headerEnd = output.indexOf(0, offset);
    if (headerEnd < 0) return false;
    const header = /^([a-f0-9]+) blob (\d+)$/.exec(output.toString('utf8', offset, headerEnd));
    if (!header || header[1] !== oid) return false;
    const size = Number(header[2]);
    const end = headerEnd + 1 + size;
    if (!Number.isSafeInteger(size) || output[end] !== 0) return false;
    measured.set(item, ratchetBlobSize(output.subarray(headerEnd + 1, end)));
    offset = end + 1;
  }
  return offset === output.length;
}

/** Every proper ancestor of a project-relative path, outermost first. */
function ancestorPaths(rel: string): string[] {
  const segments = rel.split('/');
  return segments.slice(0, -1).map((_, i) => segments.slice(0, i + 1).join('/'));
}

/**
 * Resolve `knowledge.size_ratchet` (REQ-LIB-111): the merge-base of the configured
 * ref and HEAD, and — for every over-budget item of a kind the ratchet governs —
 * that item's size at the merge-base (`null` = absent there) or why it was not
 * ratcheted. A path absent from the merge-base tree is new debt only when no
 * ancestor of it is a gitlink or a symlink there: the tree does not hold what lies
 * behind a link. Fails CLOSED: any unreadable fact makes the whole ratchet
 * unresolvable and leaves every item unratcheted (PB-013) — the evaluator turns that
 * into a fail on `.prospec.yaml`, never a silent warn. Items are annotated only once
 * every read succeeded, so a half-measured source cannot reach the evaluator. Never
 * throws: it runs inside an argument to `runChecks(...)`.
 */
function applySizeRatchet(
  cwd: string,
  value: unknown,
  inWorkTree: boolean,
  items: KnowledgeSizeItem[],
  budget: KnowledgeSizeBudget,
): KnowledgeSizeRatchet {
  const parsed = ratchetBaseRef(value);
  if ('reason' in parsed) {
    return {
      status: 'unresolvable',
      cause: 'config',
      ...(parsed.base_ref === undefined ? {} : { base_ref: parsed.base_ref }),
      reason: parsed.reason,
    };
  }
  const base_ref = parsed.base;
  const unresolvable = (cause: KnowledgeSizeRatchetCause, reason: string): KnowledgeSizeRatchet => ({
    status: 'unresolvable',
    cause,
    base_ref,
    reason,
  });
  const timeoutError = new Error('the shared 30-second Git deadline expired');
  try {
    if (!inWorkTree) return unresolvable('environment', 'not a git work tree');
    const deadline = performance.now() + GIT_READ_TIMEOUT_MS;
    const remaining = () => {
      const timeout = Math.ceil(deadline - performance.now());
      if (timeout <= 0) throw timeoutError;
      return timeout;
    };
    const read = <T>(operation: (limits: RatchetGitLimits) => T): T | null => {
      const timeout = remaining();
      try {
        const result = operation({ timeout, killSignal: 'SIGKILL' });
        remaining();
        return result;
      } catch (error) {
        if (error === timeoutError || (error as NodeJS.ErrnoException | null)?.code === 'ETIMEDOUT') throw timeoutError;
        remaining();
        return null;
      }
    };
    const captureBytes = (args: string[], input?: string, env?: NodeJS.ProcessEnv) =>
      read((limits) => gitCaptureBytes(cwd, args, { ...limits, input, env }));
    const capture = (args: string[], env?: NodeJS.ProcessEnv) => captureBytes(args, undefined, env)?.toString('utf8') ?? null;
    let projectPrefix: string | null | undefined;
    const getProjectPrefix = () => {
      if (projectPrefix === undefined) projectPrefix = read((limits) => readGitProjectPrefix(cwd, limits));
      return projectPrefix;
    };
    // Unlike collectGitTimestamps' best-effort probe, a failed probe is not "not
    // shallow" here: a gate cannot assume the history it compares against.
    const shallow = capture(['rev-parse', '--is-shallow-repository'])?.trim();
    if (shallow === undefined) {
      return unresolvable('environment', 'the shallow-clone probe (`git rev-parse --is-shallow-repository`) failed');
    }
    if (shallow === 'true') return unresolvable('history', 'shallow git clone (commit history incomplete)');
    const mergeBase = capture(['merge-base', base_ref, 'HEAD'])?.trim();
    if (!mergeBase) {
      return unresolvable('ref', `\`git merge-base ${base_ref} HEAD\` found no merge-base (unknown ref, or no common ancestor)`);
    }
    const at = `at merge-base ${mergeBase.slice(0, 12)}`;

    const targets = items.filter((i) => KNOWLEDGE_SIZE_RULES[i.kind].ratchet && overAnyBudget(i, budget));
    const measured = new Map<KnowledgeSizeItem, KnowledgeSizeItemRatchet>();
    if (targets.length > 0) {
      // Paths are project-relative, and so is git's output when it runs in the project
      // directory — which is what keeps a project below the repository root right.
      const ignoreCase = capture(['config', '--bool', '--default', 'false', 'core.ignorecase'], gitConfigEnv())?.trim();
      if (ignoreCase === undefined) return unresolvable('environment', 'the `core.ignorecase` probe failed');
      const lookups = new Map<KnowledgeSizeItem, string>();
      const measurable: KnowledgeSizeItem[] = [];
      for (const item of targets) {
        // A symlink's blob is its target path, not the content measured here; a
        // symlinked parent directory hides the file from the merge-base tree.
        if (symlinkOnPath(cwd, item.source_path)) measured.set(item, { skipped: 'symlink on its path in the working tree' });
        else measurable.push(item);
      }
      const canonical =
        ignoreCase === 'true' && measurable.length > 0
          ? read((limits) => indexPathsIgnoringCase(cwd, measurable.map((i) => i.source_path), limits))
          : undefined;
      if (canonical === null) return unresolvable('environment', `could not read the index paths for a case-insensitive lookup ${at}`);
      for (const item of measurable) {
        const lookup = canonical?.get(item.source_path) ?? item.source_path;
        if (typeof lookup === 'string') lookups.set(item, lookup);
        else measured.set(item, { skipped: 'more than one index path matches it case-insensitively' });
      }

      // Every pathspec is literal: a directory named `:x` is a path, never pathspec magic.
      const literal = (paths: Iterable<string>): string[] => [...paths].map((p) => `:(literal)${p}`);
      const listing = lookups.size > 0 ? capture(['ls-tree', '-z', mergeBase, '--', ...literal(lookups.values())]) : '';
      if (listing === null) return unresolvable('environment', `could not list the knowledge files ${at}`);
      const entries = ratchetTreeEntries(listing);
      const missing = [...lookups].filter(([, lookup]) => !entries.has(lookup));
      let ancestorEntries = new Map<string, RecordedEntry>();
      // The project directory and the repository directories above it, repository-relative:
      // a link there hides every knowledge file, yet no project-relative ancestor names it.
      let projectDirs: string[] = [];
      let projectDirEntries = new Map<string, RecordedEntry>();
      if (missing.length > 0) {
        const ancestors = [...new Set(missing.flatMap(([, lookup]) => ancestorPaths(lookup)))];
        const ancestorListing = ancestors.length > 0 ? capture(['ls-tree', '-z', mergeBase, '--', ...literal(ancestors)]) : '';
        if (ancestorListing === null) return unresolvable('environment', `could not list the ancestor directories ${at}`);
        ancestorEntries = ratchetTreeEntries(ancestorListing);
        const prefix = getProjectPrefix();
        if (prefix === null) return unresolvable('environment', 'the project prefix probe (`git rev-parse --show-prefix`) failed');
        const projectDir = prefix.replace(/\/$/, '');
        if (projectDir !== '') {
          projectDirs = [...ancestorPaths(projectDir), projectDir];
          // --full-tree reads the pathspecs and prints the paths from the repository root.
          const projectListing = capture(['ls-tree', '-z', '--full-tree', mergeBase, '--', ...literal(projectDirs)]);
          if (projectListing === null) return unresolvable('environment', `could not list the project directory ${at}`);
          projectDirEntries = ratchetTreeEntries(projectListing);
        }
      }
      const isLink = (mode: string | undefined): boolean => mode === '160000' || mode === '120000';
      const projectLink = projectDirs.find((d) => isLink(projectDirEntries.get(d)?.mode));

      const blobs: RatchetBlob[] = [];
      for (const [item, lookup] of lookups) {
        const entry = entries.get(lookup);
        if (entry === undefined) {
          const inner = ancestorPaths(lookup).find((a) => isLink(ancestorEntries.get(a)?.mode));
          const [link, linkMode] =
            projectLink !== undefined
              ? [projectLink, projectDirEntries.get(projectLink)?.mode]
              : [inner, inner && ancestorEntries.get(inner)?.mode];
          measured.set(
            item,
            link === undefined
              ? { base: null }
              : { skipped: `${link} is a ${linkMode === '160000' ? 'gitlink' : 'symlink'} at the merge-base` },
          );
        } else if (entry.mode === '120000') {
          measured.set(item, { skipped: 'symlink at the merge-base' });
        } else if (!REGULAR_BLOB_MODES.has(entry.mode)) {
          measured.set(item, { skipped: `not a regular file at the merge-base (mode ${entry.mode})` });
        } else {
          blobs.push({ item, lookup, oid: entry.oid });
        }
      }

      if (blobs.length > 0) {
        const paths = new Set(blobs.map(({ lookup }) => lookup));
        const attributeArgs = ['check-attr', '--all', '-z', '--stdin'];
        const input = [...paths].map((lookup) => `${lookup}\0`).join('');
        const indexedAttrs = captureBytes(attributeArgs, input);
        if (indexedAttrs === null) return unresolvable('environment', `could not read the knowledge file attributes ${at}`);
        // cat-file may consult worktree attributes without loading the index;
        // an indexed !attribute could hide a lower-precedence conversion.
        const worktreeAttrs = captureBytes(attributeArgs, input, { ...process.env, GIT_INDEX_FILE: '' });
        if (worktreeAttrs === null) return unresolvable('environment', `could not read the knowledge file attributes ${at}`);
        const filtered = new Set([...conversionPaths(indexedAttrs, paths), ...conversionPaths(worktreeAttrs, paths)]);
        const candidates = blobs.filter(({ lookup }) => !filtered.has(lookup));
        const prefix = candidates.length > 0 ? getProjectPrefix() : '';
        if (prefix === null) return unresolvable('environment', 'the project prefix probe (`git rev-parse --show-prefix`) failed');
        // Batch's length describes the original object. A conversion can change that
        // length, and the stdin format strips leading spaces or tabs from the path.
        const batch = candidates.filter(({ lookup }) => !/^[ \t]/.test(prefix + lookup));
        if (batch.length > 0) {
          const batchInput = batch.map(({ lookup, oid }) => `${oid} ${prefix}${lookup}\0`).join('');
          const output = captureBytes(['-c', 'core.autocrlf=false', 'cat-file', '--batch', '--filters', '-Z'], batchInput);
          if (output === null || !measureRatchetBatch(output, batch, measured)) {
            return unresolvable('environment', `could not read the knowledge blob batch ${at} (failed or incomplete)`);
          }
        }
        for (const { item, lookup } of blobs) {
          if (measured.has(item)) continue;
          const blob = captureBytes(['cat-file', '--filters', `${mergeBase}:./${lookup}`]);
          if (blob === null) return unresolvable('environment', `could not read ${item.source_path} ${at} (failed or timed out)`);
          measured.set(item, ratchetBlobSize(blob));
        }
      }
    }
    remaining();
    for (const [item, ratchet] of measured) item.ratchet = ratchet;
    return { status: 'resolved', base_ref, merge_base: mergeBase };
  } catch (err) {
    if (err === timeoutError) return unresolvable('environment', timeoutError.message);
    return unresolvable('environment', `unexpected error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Collect token_budget overrides from .prospec.yaml, utilizing YAML AST to
 * check for neighboring comments.
 */
export function collectBudgetOverrides(cwd: string): BudgetOverrideSource {
  const configPath = path.resolve(cwd, '.prospec.yaml');
  const content = readContainedText(configPath, cwd);
  if (!content) {
    return { available: false, reason: 'source unavailable: .prospec.yaml not found', source_path: '.prospec.yaml', overrides: [], ineffective: [] };
  }
  
  let doc;
  try {
    doc = parseDocument(content);
    if (doc.errors.length > 0) throw new Error('yaml parse error');
    
    const overrides: BudgetOverride[] = [];
    const ineffective: IneffectiveBudgetKey[] = [];
    const contents = doc.contents;
    let hasBudgetSection = false;
    
    if (isMap(contents)) {
      const knowledgeNode = contents.get('knowledge', true);
      if (isMap(knowledgeNode)) {
        const budgetNode = knowledgeNode.get('token_budget', true);
        if (isMap(budgetNode)) {
          hasBudgetSection = true;
          
          for (const [index, item] of budgetNode.items.entries()) {
            if (!isScalar(item.key)) continue;
            const keyNode = item.key;
            const keyStr = String(keyNode.value);
            if (!(keyStr in DEFAULT_KNOWLEDGE_TOKEN_BUDGET)) continue;
            const lineOf = (): number =>
              content.substring(0, keyNode.range?.[0] ?? 0).split('\n').length;
            // A shipped budget is never judged by size: it is not this project's to
            // set, so the key itself is the finding, whatever sits beside it — a
            // scalar, a list, a map. Only the override path needs a numeric value.
            if (isShippedBudgetField(keyStr)) {
              ineffective.push({ key: keyStr, line: lineOf() });
              continue;
            }
            if (!isScalar(item.value)) continue;

            const defaultValue = DEFAULT_KNOWLEDGE_TOKEN_BUDGET[keyStr as keyof KnowledgeSizeBudget];
            const value = Number(item.value.value);

            if (value > (defaultValue ?? 0)) {
              const line = lineOf();
              // A comment introducing the block's first key hangs on the collection,
              // not on that key — so the most natural way to justify an override
              // (a line above it) is invisible from `key.commentBefore` alone.
              const leadsTheBlock = index === 0 && !!budgetNode.commentBefore;
              const hasComment =
                !!item.key.commentBefore || !!item.value.comment || !!item.value.commentBefore || leadsTheBlock;

              overrides.push({
                key: keyStr as keyof KnowledgeSizeBudget,
                value,
                defaultValue,
                hasComment,
                line,
              });
            }
          }
        }
      }
    }
    if (!hasBudgetSection) {
      return { available: false, reason: 'no knowledge.token_budget section configured', source_path: '.prospec.yaml', overrides: [], ineffective: [] };
    }
    
    return {
      available: true,
      source_path: '.prospec.yaml',
      overrides,
      ineffective,
    };
  } catch {
    return { available: false, reason: 'source unavailable: failed to parse .prospec.yaml AST', source_path: '.prospec.yaml', overrides: [], ineffective: [] };
  }
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const stringItems = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/**
 * Module paths and generated-artifact patterns the source digest refuses (REQ-LIB-107),
 * read as written — before `clampModulePaths` drops the ones that escape the project. Values
 * come from the same `toJS()` reading `parseYaml` gives
 * `loadModuleMap` and the config, so aliases, merge keys and directives agree. A `.prospec.yaml`
 * that resolves outside the project — a symlinked config — is unsupported: `readConfig` would
 * follow it where this contained read cannot, so the check skips rather than pass unseen.
 * Unreadable inputs skip, never throw: this collector is an argument to `runChecks(...)`.
 */
export function collectUnsupportedModulePaths(cwd: string, knowledgePath: string): UnsupportedModulePathSource {
  const mapText = readModuleMapRaw(knowledgePath);
  const mapDoc = mapText === null ? null : parseDocument(mapText);
  const mapPath = path.relative(cwd, path.join(knowledgePath, 'module-map.yaml')).split(path.sep).join('/');
  const declared: Array<{ owner: string; value: string; source_path: string }> = [];
  const modules = mapDoc !== null && mapDoc.errors.length === 0 ? asRecord(mapDoc.toJS())?.modules : undefined;
  for (const entry of Array.isArray(modules) ? modules : []) {
    const module = asRecord(entry);
    if (module === null) continue;
    const owner = typeof module.name === 'string' ? module.name : '';
    for (const value of stringItems(module.paths)) declared.push({ owner, value, source_path: mapPath });
  }
  const config = readContained(path.resolve(cwd, '.prospec.yaml'), cwd);
  if (!config.ok && config.reason === 'escaped') {
    return { available: false, reason: 'source unavailable: .prospec.yaml resolves outside the project — a symlinked config is unsupported', paths: [] };
  }
  if (!config.ok && config.reason === 'unreadable') {
    return { available: false, reason: 'source unavailable: .prospec.yaml cannot be read', paths: [] };
  }
  const configDoc = config.ok ? parseDocument(config.text) : null;
  if (configDoc !== null && configDoc.errors.length === 0) {
    for (const value of stringItems(asRecord(asRecord(configDoc.toJS())?.knowledge)?.generated_artifacts)) {
      declared.push({ owner: 'knowledge.generated_artifacts', value, source_path: '.prospec.yaml' });
    }
    for (const value of stringItems(asRecord(configDoc.toJS())?.exclude)) {
      declared.push({ owner: 'exclude', value, source_path: '.prospec.yaml' });
    }
  }
  const paths = declared.flatMap(({ owner, value, source_path }) => {
    const spec = classifyModulePathSpec(value, cwd);
    return spec.kind === 'refused' ? [{ owner, path: value, reason: spec.reason, hint: spec.hint, source_path }] : [];
  });
  return { available: true, paths };
}

/**
 * Authoring mode — the project holds the skill templates that generate the
 * deployed `SKILL.md` files, so a size finding on one names something it can fix.
 */
const SKILL_TEMPLATE_SOURCE_DIR = 'src/templates/skills';

/**
 * Top-level `_*.md` names under the knowledge base — the same glob
 * `scanDir('_*.md', { cwd: knowledgeRoot })` gives the index writers, listed here
 * without `scanDirSync` for the reasons `budgetedMarkdownFiles` documents.
 *
 * Two deliberate divergences from those writers, both in the direction of
 * measuring MORE (a budget that exempts a file silently fails open, which is the
 * defect this check exists to remove): `SENSITIVE_PATTERNS` is not applied, so
 * `_secret-rotation-rules.md` is measured though index.md does not list it; and a
 * SYMLINKED `_*.md` is measured, where the writers' `onlyFiles: true` +
 * `followSymbolicLinks: false` drops it. Both are gaps on the writers' side.
 */
function conventionFileNames(cwd: string, knowledgeRel: string): string[] {
  try {
    return readdirSync(path.resolve(cwd, knowledgeRel), { withFileTypes: true })
      .filter((e) => !e.isDirectory() && e.name.startsWith('_') && e.name.endsWith('.md'))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

/** Directory entry names, or `[]` when the path is missing, a file, or unreadable. */
function readdirNamesOrEmpty(absDir: string): string[] {
  try {
    return readdirSync(absDir).sort();
  } catch {
    return [];
  }
}

/**
 * Every `.md` under `dirRel`, recursively, as sorted repo-relative paths.
 *
 * Deliberately NOT `markdownFiles`/`scanDirSync`, which this collector briefly
 * used and must not, for two measured reasons. (1) `scanDirSync` THROWS
 * `ScanError` on an unreadable entry, and `collectKnowledgeSize` is evaluated as
 * an ARGUMENT to `runChecks(...)` — one `references/` path that is a file rather
 * than a directory took all fifteen verdicts down with it. This walk closes the
 * shapes THIS collector owns; an EACCES directory under a `markdownRoots` path
 * still aborts the run from `collectMarkdownLinks`' `scanDirSync`, and a
 * `specs/features` that is a file aborts it from `collectReqDefinitions`' bare
 * `readdirSync` — both pre-existing, reproducible on the parent commit, and NOT
 * fixed here. (2) It merges `SENSITIVE_PATTERNS`, which
 * silently drops a Feature Spec named `secret-rotation.md` or
 * `credential-vault.md`; a budget gate that fails OPEN is the exact defect this
 * check exists to remove, and a spec is not a credential.
 *
 * `isSafeResourceName` is the ONE name filter — it admits only `[A-Za-z0-9]`-initial
 * names, which already excludes `_archived*` artifacts and dotfiles. A symlinked
 * `.md` FILE is a candidate (containment stays the canonical reader's realpath
 * check, and skipping it would silently drop a real measurement — the argument
 * `moduleKnowledgeFiles` makes), but a symlinked sub-DIRECTORY is NOT descended
 * into: `followSymbolicLinks: false` is what the replaced `scanDirSync`
 * guaranteed, and without it one `features/loop -> ..` turns a single spec into
 * tens of thousands of duplicate items. `depth` is the backstop for a deep real tree.
 *
 * The walk ROOT is deliberately NOT given that rule, even though `readdirSync`
 * resolves the last segment of its own argument. Refusing a symlinked root was
 * tried and reverted: it silently zeroed every measurement for a project that
 * legitimately symlinks `specs/features` or a skill's `references/` — a budget
 * failing OPEN on a normal deployment, which is worse than the bounded oddity it
 * prevented (a self-referential root like `references -> ..` re-listing one file
 * under the wrong kind, one level deep, from a configuration nothing generates).
 */
function budgetedMarkdownFiles(cwd: string, dirRel: string, depth = 10): string[] {
  if (depth <= 0) return [];
  let entries: Dirent[];
  try {
    entries = readdirSync(path.resolve(cwd, dirRel), { withFileTypes: true });
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const entry of entries) {
    if (!isSafeResourceName(entry.name)) continue;
    const rel = path.join(dirRel, entry.name).replace(/\\/g, '/');
    // A `.md` name is a file candidate even when it is a symlink or an unreadable
    // directory — the reader turns those into "absent" without erroring.
    if (entry.name.endsWith('.md')) found.push(rel);
    else if (entry.isDirectory()) found.push(...budgetedMarkdownFiles(cwd, rel, depth - 1));
  }
  return found.sort();
}

/**
 * The deployed skill artifacts, deduplicated across every agent skill path. The
 * same skill is written to `.claude/skills` AND `.agents/skills`, so measuring
 * each copy would multiply one oversized skill into one finding per agent. The
 * LARGEST copy is kept — the budget asks whether the skill fits, and the worst
 * case is the binding one.
 *
 * Identity is `{skill}` for a SKILL.md and `{skill}/{basename}` for a reference —
 * the SKILL name is part of the key on purpose. Keying a reference by basename
 * alone deduplicates across DIFFERENT skills, and two skills may ship different
 * files under one basename: the smaller one then disappears and can never warn.
 * Deduplicating only what deployment actually duplicates (one skill NAME across
 * agent paths) costs a second finding for a shared oversized reference and buys
 * back the guarantee that nothing measured is silently dropped.
 *
 * The key is the directory name, so two differently-named directories are two
 * skills even when one is a symlink to the other — deliberately: the harness
 * dispatches on the directory name, so it really would load both, and collapsing
 * them by resolved path would under-report a genuinely doubled load.
 */
function collectAuthoredSkillItems(cwd: string): KnowledgeSizeItem[] {
  const largestByName = new Map<string, KnowledgeSizeItem>();
  const consider = (name: string, item: KnowledgeSizeItem): void => {
    const key = `${item.kind}:${name}`;
    const seen = largestByName.get(key);
    if (seen === undefined || item.tokens > seen.tokens) largestByName.set(key, item);
  };
  // Sorted so a tie between two agent paths resolves to the same copy on every
  // machine (the first wins — `consider` replaces only on strictly greater).
  const skillPaths = [...new Set(Object.values(AGENT_CONFIGS).map((a) => a.skillPath))].sort();
  for (const skillPath of skillPaths) {
    let skillDirs: Dirent[];
    try {
      skillDirs = readdirSync(path.resolve(cwd, skillPath), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const dir of skillDirs) {
      // A symlinked skill directory reports `isDirectory() === false`; skipping it
      // would leave a really-deployed skill unmeasured (budget failing open).
      if (!(dir.isDirectory() || dir.isSymbolicLink()) || !isSafeResourceName(dir.name)) continue;
      const skillRel = path.join(skillPath, dir.name, 'SKILL.md').replace(/\\/g, '/');
      const skillText = readContainedFile(cwd, skillRel);
      if (skillText !== null) {
        consider(dir.name, {
          source_path: skillRel,
          kind: 'skill',
          tokens: estimateTokens(skillText),
          lines: countLines(skillText),
        });
      }
      for (const relPath of budgetedMarkdownFiles(cwd, path.join(skillPath, dir.name, 'references'))) {
        const refText = readContainedFile(cwd, relPath);
        if (refText === null) continue;
        consider(`${dir.name}/${path.basename(relPath)}`, {
          source_path: relPath,
          kind: 'reference',
          tokens: estimateTokens(refText),
          lines: countLines(refText),
        });
      }
    }
  }
  return [...largestByName.values()].sort((a, b) =>
    a.source_path < b.source_path ? -1 : a.source_path > b.source_path ? 1 : 0,
  );
}

/** Collect checkbox/kind state from every active change's tasks.md. */
export function collectTaskStates(cwd: string, archive?: ArchiveInputSet): TaskSource {
  const changesDir = path.resolve(cwd, '.prospec/changes');
  if (!existsSync(changesDir)) {
    return {
      available: false,
      reason: 'source unavailable: .prospec/changes/ not found (not version-controlled)',
      changes: [],
    };
  }
  // The frozen kind grammar has exactly one executable copy: lib/task-markers
  // (shared with archive.service so verify V1 and archive can never disagree).
  const changes: TaskSource['changes'] = [];
  for (const name of (archive ? [...archive.keys()] : readdirSync(changesDir)).sort()) {
    const tasksPath = path.join(changesDir, name, 'tasks.md');
    if (!archive && !existsSync(tasksPath)) continue;
    const tasks: TaskItem[] = [];
    const body = archive ? acceptedInputs(archive, name)?.['tasks.md']?.toString('utf8') ?? null : readTextOrSkip(tasksPath);
    if (body === null) continue;
    body.split('\n').forEach((line, i) => {
      const task = parseTaskLine(line);
      if (task === null) return;
      tasks.push({ ...task, line: i + 1 });
    });
    changes.push({
      name,
      tasks_path: path.relative(cwd, tasksPath).replace(/\\/g, '/'),
      tasks,
    });
  }
  return { available: true, changes };
}

/** REQ-{PREFIX}-{NNN} → {PREFIX} (multi-segment safe, e.g. API-MIDDLEWARE). */
export function reqIdToPrefix(id: string): string {
  return id.replace(/^REQ-/, '').replace(/-\d+$/, '');
}

export interface FeatureSpecReqs {
  /** Canonical slug = filename without `.md` (matches frontmatter `feature:`). */
  feature: string;
  source_path: string;
  reqs: Array<{ id: string; prefix: string; line: number }>;
}

export interface FeatureMapGovernanceSource {
  available: boolean;
  reason?: string;
  featureMap: FeatureMap;
  /** module-map module names — the legal-prefix and module-edge universe. */
  moduleNames: string[];
  specs: FeatureSpecReqs[];
}

/**
 * Collect the facts both feature-map governance checks share: the loaded
 * index, the module name set, and every active REQ heading grouped by the
 * feature spec that owns it. The index is optional — when feature-map.yaml is
 * absent the source is unavailable, so both checks skip (never a false
 * positive). A present-but-invalid index fails loud via loadFeatureMap.
 */
export function collectFeatureMapGovernance(
  featuresDir: string,
  knowledgePath: string,
  cwd: string,
  moduleMap: ModuleMap,
): FeatureMapGovernanceSource {
  const empty = { featureMap: { features: [] }, moduleNames: [], specs: [] };
  const featureMap = loadFeatureMap(knowledgePath);
  if (featureMap === null) {
    return {
      available: false,
      reason: 'source unavailable: feature-map.yaml not present (optional index — checks skipped)',
      ...empty,
    };
  }
  if (!existsSync(featuresDir)) {
    return { available: false, reason: `source unavailable: ${featuresDir} not found`, ...empty };
  }
  const specs: FeatureSpecReqs[] = [];
  // Line-by-line so each REQ keeps its own line number for the finding anchor —
  // deliberately NOT `indexSpec`, whose record `start` is a character offset.
  const scanReqs = (body: string, reqs: FeatureSpecReqs['reqs']): void => {
    body.split('\n').forEach((line, i) => {
      const id = matchReqHeading(line)?.id;
      if (id === undefined) return;
      reqs.push({ id, prefix: reqIdToPrefix(id), line: i + 1 });
    });
  };
  for (const feature of listFeatureSpecs(featuresDir)) {
    const loaded = loadFeatureSpecContent(featuresDir, feature);
    if (loaded === null) continue;
    const reqs: FeatureSpecReqs['reqs'] = [];
    const sc = loaded.specContent;
    // A REQ defined only in a `features/{feature}/` slice enters the feature↔module
    // and prefix checks too — main first, then each slice in a stable order.
    if (typeof sc === 'string') {
      scanReqs(sc, reqs);
    } else {
      scanReqs(sc.main, reqs);
      for (const name of Object.keys(sc.slices).sort()) scanReqs(sc.slices[name]!, reqs);
    }
    specs.push({
      feature,
      source_path: path.relative(cwd, loaded.mainFile).replace(/\\/g, '/'),
      reqs,
    });
  }
  return { available: true, featureMap, moduleNames: moduleMap.modules.map((m) => m.name), specs };
}

interface PathMatcher {
  name: string;
  weight: number;
  test: (relPath: string) => boolean;
}

/**
 * Build a matcher for one module-map path. A domain glob (`**\/auth/**`) matches
 * any file carrying that directory segment; a literal prefix (`src/lib`, also
 * `packages/web/**`) matches by path-prefix. Literal prefixes always outrank
 * globs, and among each kind the longer match wins.
 */
function makePathMatcher(rawPrefix: string, name: string): PathMatcher {
  const prefix = rawPrefix.replace(/\/+$/, '');
  if (prefix.startsWith('**/')) {
    const segment = prefix.replace(/\/\*\*$/, '').slice(3);
    return { name, weight: segment.length, test: (p) => p.split('/').includes(segment) };
  }
  const literal = prefix.replace(/\/\*\*$/, '');
  return {
    name,
    weight: 1000 + literal.length,
    test: (p) => p === literal || p.startsWith(`${literal}/`),
  };
}

/** Map a repo-relative path to its module by longest module-map path prefix. */
export function moduleAttributor(
  moduleMap: ModuleMap, policy: 'first' | 'unique' = 'first',
): (relPath: string) => string | null {
  const counts = new Map<string, number>();
  if (policy === 'unique') {
    for (const { name } of moduleMap.modules) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const matchers = moduleMap.modules
    .flatMap((m) => m.paths.map((p) => makePathMatcher(p, m.name)))
    .sort((a, b) => b.weight - a.weight);
  return (relPath) => {
    const normalized = relPath.replace(/\\/g, '/');
    let owner: PathMatcher | undefined;
    for (const matcher of matchers) {
      if (owner && matcher.weight < owner.weight) break;
      if (!matcher.test(normalized)) continue;
      if (policy === 'first') return matcher.name;
      if (!matcher.name.trim() || counts.get(matcher.name) !== 1) return null;
      if (owner && owner.name !== matcher.name) return null;
      owner = matcher;
    }
    return owner?.name ?? null;
  };
}

/**
 * Split the modules a change's diff touches into those a requirement already
 * acknowledged and those only a file-path diff attributes — the stamp-only
 * candidates, typically a generated artifact pulling in its module (a bundled
 * template regenerated under `src/lib/**`). `acknowledged` names the REQ-prefix
 * modules the caller already resolved; the comparison is case-insensitive. A path
 * no module claims contributes to neither set, exactly as `moduleAttributor`
 * returns null for it. Pure — the git read that feeds `changedPaths` lives in
 * `changedPathsFromWorkTree`, so the split itself is unit-tested without git.
 */
export function partitionDiffAttributedModules(
  changedPaths: readonly string[],
  moduleMap: ModuleMap,
  acknowledged: readonly string[],
): { diffAttributed: string[]; stampOnly: string[] } {
  const attribute = moduleAttributor(moduleMap);
  const diffAttributed = new Set<string>();
  for (const p of changedPaths) {
    const mod = attribute(p);
    if (mod !== null) diffAttributed.add(mod);
  }
  const ack = new Set(acknowledged.map((m) => m.toLowerCase()));
  const stampOnly = [...diffAttributed].filter((m) => !ack.has(m.toLowerCase())).sort();
  return { diffAttributed: [...diffAttributed].sort(), stampOnly };
}

/**
 * Existence check that refuses to follow a symlink out of the repo. A target
 * whose lexical path stays inside cwd but whose real (symlink-resolved) path
 * lands outside is reported as non-existent, closing the existence oracle.
 */
function existsContained(abs: string, cwd: string): boolean {
  // Existence and containment only — deliberately NOT the whole contained read:
  // a markdown link pointing at a real directory must count as EXISTING (else
  // collectMarkdownLinks invents a broken-link FAIL) while being unreadable.
  // The predicate itself is knowledge-reader's, so this is not a third copy.
  return existsSync(abs) && isContainedPath(abs, cwd);
}

/**
 * Read a file the caller ENUMERATED from disk, skipping it when the read fails.
 *
 * Containment is deliberately absent here: these callers walk a root they were
 * handed and must keep scanning exactly what they scanned before. What changes is
 * only the failure mode — a directory wearing a `.md` name (or a revoked
 * permission) used to throw EISDIR out of the collector during `runChecks(...)`
 * argument evaluation, taking all thirteen other verdicts with it. One
 * pathological entry may cost its own line, never the whole run.
 */
function readTextOrSkip(absPath: string): string | null {
  try {
    return readFileSync(absPath, 'utf-8');
  } catch {
    return null;
  }
}

// The extensions the import-direction scan understands — the SINGLE source for
// the index member filter. NOTE: this check is JS/TS-ESM-specific (the `import … from '…'`
// regex in collectImportEdges parses ESM syntax only); a downstream project in
// another language gets no import-direction edges from it. Widening to other
// languages means per-language import parsing, not just more extensions here.
const IMPORT_SCAN_EXTS = ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx'] as const;
const IMPORT_SCAN_FILE_RE = new RegExp(`\\.(?:${IMPORT_SCAN_EXTS.join('|')})$`);

function markdownFiles(root: string, cwd: string): Array<{ file: string; relPath: string }> {
  const absRoot = path.resolve(cwd, root);
  if (!existsSync(absRoot)) return [];
  const { files } = scanDirSync('**/*.md', { cwd: absRoot, exclude: ARCHIVED_EXCLUDES });
  return files.map((f) => ({
    file: path.join(absRoot, f),
    relPath: path.join(path.relative(cwd, absRoot), f).replace(/\\/g, '/'),
  }));
}

function isCheckableLink(raw: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return false; // http:, https:, mailto:, vscode:, …
  if (raw.startsWith('#') || raw.startsWith('/')) return false;
  if (raw.includes('{') || raw.includes('*')) return false; // placeholder / glob noise
  return true;
}

/** Read a repo-relative file, refusing to escape the repo (symlink-resolved). */
function readContainedFile(cwd: string, relPath: string): string | null {
  const abs = path.resolve(cwd, relPath);
  // Lexical reject first (cheap, no FS touch); realpath containment and the
  // "exists but unreadable → absent" rule belong to the ONE shared helper —
  // a second copy here is exactly how the two drifted into disagreeing about
  // read failures, which cost an entire check run per pathological file (PB-006).
  if (path.relative(cwd, abs).startsWith('..')) return null;
  return readContainedText(abs, cwd);
}

/**
 * A module's knowledge files — its `README.md` plus every extracted sub-module
 * sibling — as sorted entry names.
 *
 * ONE source for both collectors that walk a module directory (size budget and
 * staleness): a hand-copied walk in each would drift the moment a skip rule
 * changes (PB-006). Subdirectories, non-`.md` entries and names rejected by
 * `isSafeResourceName` are skipped rather than measured — a module directory may
 * hold diagrams or an editor's dotfile, and neither is knowledge the budget
 * governs.
 *
 * A symlink is a CANDIDATE, not a skip: containment is the readers' job
 * (`readModuleReadme`/`readContainedFile` both resolve realpath and reject a
 * target outside the tree), so filtering symlinks here buys no safety and
 * silently drops a real measurement — a symlinked README used to be measured
 * through `readModuleReadme` and would have gone unmeasured, i.e. the budget
 * gate failing OPEN. Sorted so the emitted item order is reproducible across
 * machines rather than inheriting readdir order.
 */
function moduleKnowledgeFiles(modulesDir: string, moduleName: string): string[] {
  try {
    return readdirSync(path.join(modulesDir, moduleName), { withFileTypes: true })
      .filter((e) => !e.isDirectory() && e.name.endsWith('.md') && isSafeResourceName(e.name))
      .map((e) => e.name)
      .sort();
  } catch {
    // not a directory / unreadable — the module simply contributes no knowledge file
    return [];
  }
}

/** Text line count (matches `wc -l`: a trailing newline does not add a line). */
function countLines(text: string): number {
  if (text === '') return 0;
  const n = text.split('\n').length;
  return text.endsWith('\n') ? n - 1 : n;
}

/**
 * Count a code-call token outside comments AND strings — a commented-out or
 * string-embedded call is not a real call. Block comments, template literals,
 * and quoted strings are blanked (newlines preserved) BEFORE stripping line
 * comments, so a `//` inside a string (e.g. `"spec://x"`) can no longer
 * truncate the line and undercount a real call after it.
 */
function countCalls(content: string, token: RegExp): number {
  const code = content
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/`(?:\\[\s\S]|[^\\`])*`/g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/(['"])(?:\\.|(?!\1)[^\\\n])*\1/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '');
  return (code.match(new RegExp(token.source, 'g')) ?? []).length;
}

/** Upper bound on captured git stdout. The default 1 MB silently turned a large
 *  `git diff HEAD` into an ENOBUFS failure — and a failure the digest then folded
 *  into a CONSTANT, disabling staleness detection exactly when a change is big.
 *  Generous enough that a real diff never trips it; bounded so a pathological
 *  repo cannot exhaust memory unnoticed. */
const GIT_CAPTURE_MAX_BUFFER = 256 * 1024 * 1024;

/** Run git and capture stdout — null on failure, '' on empty success (the two
 *  must stay distinct: an empty diff is a valid state, a git failure is not). */
function gitCapture(cwd: string, args: string[]): string | null {
  try {
    return gitCaptureBytes(cwd, args).toString('utf8');
  } catch {
    return null;
  }
}

function gitCaptureBytes(
  cwd: string,
  args: string[],
  options: Pick<ExecFileSyncOptions, 'env' | 'input' | 'timeout' | 'killSignal'> = {},
): Buffer {
  // The pathspecs prospec builds carry their own magic; these variables would reread them.
  const env: NodeJS.ProcessEnv = { ...(options.env ?? process.env) };
  for (const name of PATHSPEC_ENV) delete env[name];
  return execFileSync('git', args, { ...options, cwd, env, stdio: 'pipe', maxBuffer: GIT_CAPTURE_MAX_BUFFER });
}

type RecordedEntry = { mode: string; oid: string };

/**
 * Stage-0 entries in a temporary index. A roots query starts empty and checks
 * every supplied root before filtering. Otherwise copy the index located through
 * `rev-parse --git-path index` under the inherited environment, the one the inventory read —
 * after running `git <subcommand> <args>` against it, project-relative. Each copy gets a fresh
 * temporary directory, removed however git ends, and keeps the index's mtime: git re-reads an
 * entry staged in the index's own second only while the index file still carries that second.
 * `core.splitIndex` stays off (a split index would write a shared index into the git
 * directory) and `core.hooksPath` points at /dev/null, as for `gitSnapshot`; hooks configured
 * through `hook.<name>` keys still run. Throws with git's own message on refusal.
 */
function recordIntoIndexCopy(
  cwd: string, index: string | { roots: string[]; pattern: string }, subcommand: string, args: string[],
  options: { config?: string[]; input?: string; ownObjects?: boolean } = {},
): Map<string, RecordedEntry> {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'prospec-digest-'));
  try {
    const copy = path.join(temp, 'index');
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_INDEX_FILE: copy, GIT_NO_LAZY_FETCH: '1' };
    for (const name of PATHSPEC_ENV) delete env[name];
    try {
      if (typeof index === 'string') {
        // Stat before copying: an index rewritten in between leaves an older mtime, so more entries stay racy.
        const { atime, mtime } = statSync(index);
        copyFileSync(index, copy);
        utimesSync(copy, atime, mtime);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const run = { ...env };
    if (options.ownObjects) {
      mkdirSync(path.join(temp, 'objects'));
      run.GIT_OBJECT_DIRECTORY = path.join(temp, 'objects');
      delete run.GIT_ALTERNATE_OBJECT_DIRECTORIES;
    }
    try {
      execFileSync('git', ['-c', 'core.splitIndex=false', '-c', 'core.hooksPath=/dev/null', ...(options.config ?? []), subcommand, ...args], {
        cwd, env: run, stdio: 'pipe', timeout: GIT_READ_TIMEOUT_MS, maxBuffer: GIT_CAPTURE_MAX_BUFFER,
        ...(options.input === undefined ? {} : { input: options.input }),
      });
    } catch (error) {
      const failure = error as { stderr?: unknown; signal?: string | null; code?: string };
      const stated = String(failure.stderr ?? '').split('\n').find((line) => /^(error|fatal): /.test(line));
      const ended = failure.code === 'ETIMEDOUT' ? ' timed out' : failure.signal ? ` ended by ${failure.signal}` : ' failed';
      throw new Error(stated ?? `git ${subcommand}${ended}`);
    }
    const recorded = new Map<string, RecordedEntry>();
    for (const entry of readIndexEntries(cwd, { decoding: 'strict', env })) {
      const record = parseIndexRecord(entry);
      if (record.stage === '0') recorded.set(record.file, { mode: record.mode, oid: record.oid });
    }
    if (typeof index !== 'string') {
      if (recorded.size !== index.roots.length || index.roots.some(root => !recorded.has(root))) {
        throw new Error('Cannot prove nested gitlink membership');
      }
      const matches = new Set(readIndexEntries(cwd, {
        decoding: 'strict', env, pathspecs: [index.pattern],
      }).map(entry => parseIndexRecord(entry).file));
      for (const root of recorded.keys()) if (!matches.has(root)) recorded.delete(root);
    }
    return recorded;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** The index the inventory read, as an absolute path. */
function locateIndex(cwd: string): string {
  const located = gitCapture(cwd, ['rev-parse', '--git-path', 'index'])?.trim();
  if (!located) throw new Error('git cannot locate the index');
  return path.resolve(cwd, located);
}

/**
 * Which indexed paths `git add -u` would keep for the project's work tree (REQ-LIB-015): the add writes
 * its objects into a directory of its own with no alternate, so no object of the repository is
 * written or freshened — user clean filters it runs may still write where they keep content.
 * Unable to read index blobs, it can convert line endings differently, so only its paths are
 * trusted, never its object ids; `core.safecrlf` is off for the same reason.
 */
function recordMembership(cwd: string, index: string): Map<string, RecordedEntry> {
  return recordIntoIndexCopy(cwd, index, 'add', ['-u', '--', '.'],
    { config: ['-c', 'core.safecrlf=false'], ownObjects: true });
}

/**
 * The object id git would record for each of `files` (REQ-LIB-015): `update-index --info-only`
 * over an index copy reads the repository's objects — so `text=auto` and `core.autocrlf` decide
 * as a real add would — and writes none. Run under the user's git configuration, deliberately
 * not `fixedGitEnv`: clean filters and line-ending settings are what `git add` applies.
 */
function recordObjectIds(cwd: string, index: string, files: readonly string[]): Map<string, RecordedEntry> {
  return recordIntoIndexCopy(cwd, index, 'update-index', ['--add', '--remove', '--replace', '--info-only', '-z', '--stdin'],
    { input: files.map((file) => `${file}\0`).join('') });
}

/** Last commit touching `pathspecs`, ignoring the `excludes` pathspecs; null when no pathspec
 *  remains, since `git log -1 --` alone would answer with the newest commit of the repository.
 *
 *  A pathspec the local git cannot parse fails the capture — and folding THAT
 *  into null would report "no source commit" as a fact in `knowledge_health`
 *  (PB-013: a swallowed error must not turn a fact into a constant). Fall
 *  back to the unexcluded query: noisier than intended, but true. */
function gitLastCommit(
  cwd: string,
  pathspecs: string[],
  excludes: readonly string[] = [],
): string | null {
  if (pathspecs.length === 0) return null;
  const args = ['log', '-1', '--format=%cI', '--', ...pathspecs];
  if (excludes.length > 0) {
    // Fall through on BOTH empty answers, not only on a failed capture: a
    // pathspec git cannot parse and an exclusion covering every file the module
    // has are the same fact here — no excluded answer exists. Folding either into
    // null would report a module one configured glob (`src/**`) covers as never
    // committed. The unexcluded timestamp is noisier but true — the degradation
    // PB-013 prescribes.
    const excluded = gitCapture(cwd, [...args, ...excludes])?.trim();
    if (excluded) return excluded;
  }
  const out = gitCapture(cwd, args);
  if (out === null) throw new Error(`git log capture failed for paths: ${pathspecs.join(' ')}`);
  return out.trim() || null;
}

/**
 * Content fingerprint of ONE change's `delta-spec.md` (REQ-LIB-045) — the narrow
 * sibling of `computeChangeDigest`, and narrow on purpose.
 *
 * `computeChangeDigest` excludes `.prospec/` so that a `--record-review`, a status
 * write or an `agent sync` cannot self-trip the review baseline. The cost of that
 * exclusion is that the delta-spec — the ONE artifact archive copies verbatim into
 * `specs/features/**` — sits outside every provenance gate: a review round that
 * corrects a REQ's behavior without folding the correction back into its `**Spec:**`
 * block leaves review- and test-provenance green while archive reverts the fix.
 * Widening the whole-tree digest to cover `.prospec/` would red every baseline on
 * any artifact edit, which is the very thing that exclusion exists to prevent, so
 * the coverage is bought with this separate, single-file fingerprint instead.
 *
 * Deliberately git-free: it hashes bytes, so it works the same in a fresh clone, a
 * shallow clone, or a directory that is not a repository at all. Returns null when
 * the file is absent (a scale with no delta-spec — the caller skips that change)
 * and when it cannot be read (PB-013: an unreadable source degrades to an honest
 * null, never to a constant that would certify a stale landing block as current).
 */
export function computeDeltaSpecDigest(changeDir: string, inputs?: ArchiveInputs): string | null {
  try {
    const contents = inputs ? inputs['delta-spec.md'] : readFileSync(path.join(changeDir, 'delta-spec.md'));
    if (!contents) return null;
    return createHash('sha256').update('delta-spec\0').update(contents).digest('hex');
  } catch {
    return null;
  }
}

function gitPaths(cwd: string, args: string[], env?: NodeJS.ProcessEnv, timeout?: number): string[] {
  const bytes = execFileSync('git', args, { cwd, stdio: 'pipe', maxBuffer: GIT_CAPTURE_MAX_BUFFER, ...(env === undefined ? {} : { env }), ...(timeout === undefined ? {} : { timeout }) });
  const decoded = bytes.toString('utf8');
  if (!Buffer.from(decoded).equals(bytes)) throw new Error('Git path cannot be decoded losslessly');
  if (decoded !== '' && !decoded.endsWith('\0')) throw new Error('Incomplete NUL Git capture');
  return decoded === '' ? [] : decoded.slice(0, -1).split('\0');
}

export type SnapshotMembership = 'index' | 'preservation';

/** One shared index listing record: an untracked path, or an index
 *  entry that must be a plain stage-0 entry the work tree holds. Shared by the
 *  superproject and every submodule, so both refuse the same unprovable shapes. */
function parseInputRecord(
  entry: string,
  label: (file: string) => string,
): { file: string; gitlink: boolean; mode: string | null; oid: string | null } {
  if (entry.startsWith('? ')) return { file: entry.slice(2), gitlink: false, mode: null, oid: null };
  const record = parseIndexRecord(entry);
  if (record.assumeUnchanged) throw new Error(`Unprovable assume-unchanged input: ${label(record.file)}`);
  if (hiddenIndexShape(record) !== null) throw new Error(`Unprovable sparse or unmerged input: ${label(record.file)}`);
  return { file: record.file, gitlink: record.mode === '160000', mode: record.mode, oid: record.oid };
}

/** Effective superproject inputs, which of them are gitlinks (submodules), and each one's index identity. */
function inputFiles(cwd: string, membership: SnapshotMembership = 'index', showAssumeUnchanged = false): {
  files: string[];
  gitlinks: Set<string>;
  index: Map<string, { mode: string | null; oid: string | null }>;
  bookkeeping: Set<string>;
} {
  const index = new Map<string, { mode: string | null; oid: string | null }>();
  const gitlinks = new Set<string>();
  const bookkeeping = new Set<string>();
  for (const entry of readIndexEntries(cwd, { decoding: 'strict', includeUntracked: membership === 'preservation', showAssumeUnchanged })) {
    const file = entry.startsWith('? ') ? entry.slice(2) : /\t([\s\S]+)$/.exec(entry)?.[1];
    // Bookkeeping is out of scope before its index shape is judged.
    if (file !== undefined && !inEvidenceScope(file)) { bookkeeping.add(file); continue; }
    const record = parseInputRecord(entry, (f) => f);
    if (record.gitlink) gitlinks.add(record.file);
    index.set(record.file, { mode: record.mode, oid: record.oid });
  }
  return { files: [...index.keys()].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))), gitlinks, index, bookkeeping };
}

/** The first path status reports changed that is neither listed nor deleted — an input added between the two captures. */
function addedDuringCapture(state: ReturnType<typeof workTreePaths>, listed: ReadonlyMap<string, unknown>): string | undefined {
  return state.changed.find((file) => !listed.has(file) && !state.deleted.has(file));
}

/** The listing and status the module source digests read (REQ-LIB-070), for a caller with no
 *  evidence snapshot to share; throws when either capture fails or they disagree on membership. */
export function captureSourceInventory(cwd: string): SourceInventory {
  const { index, bookkeeping } = inputFiles(cwd);
  const state = workTreePaths(cwd, 'index');
  const added = addedDuringCapture(state, index);
  if (added !== undefined) throw new Error(`Input membership changed during capture: ${added}`);
  return { entries: index, changed: new Set(state.changed), changedBookkeeping: state.bookkeeping, bookkeeping };
}

/** The caller's inventory; its capture failure, rethrown rather than captured again; or, with
 *  neither, a fresh capture. */
function sharedInventory(cwd: string, given: SourceInventory | Error | undefined): SourceInventory {
  if (given instanceof Error) throw given;
  return given ?? captureSourceInventory(cwd);
}

/** One input of the snapshot under its superproject-relative key. A submodule's own
 *  deletions are confirmed against its own index, not the superproject's status. */
interface SnapshotEntry { key: string; absolute: string; gitlink?: 'checkout' | 'uninitialized'; deletedIn?: string }

/** A gitlink is proven by the bytes its checkout holds, under `<gitlink>/<file>` and
 *  by the superproject's own rules (#352) — never by the commit it names, which fixes
 *  neither an uninitialized checkout, nor smudge or line-ending bytes, nor a nested
 *  checkout. The submodule is read through `git-read` (fixed environment, no optional
 *  locks, bounded), and its nested gitlinks are expanded the same way. */
function expandGitlink(repository: string, file: string, key: string, membership: SnapshotMembership, rechecks?: Array<() => void>): SnapshotEntry[] {
  const absolute = path.join(repository, file);
  const state = gitlinkCheckoutState(repository, file);
  rechecks?.push(() => {
    if (gitlinkCheckoutState(repository, file) !== state) throw new Error(`Gitlink checkout changed during capture: ${key}`);
  });
  // Not a checkout here: an ordinary input of the repository that lists it.
  if (state === 'absent' || state === 'other') return [{ key, absolute, deletedIn: repository }];
  if (state === 'stray') throw new Error(`Unprovable gitlink checkout: ${key}`);
  if (state === 'uninitialized') return [{ key, absolute, gitlink: 'uninitialized' }];
  const entries: SnapshotEntry[] = [{ key, absolute, gitlink: 'checkout' }];
  const seen = new Set<string>();
  const list = () => readIndexEntries(absolute, {
    decoding: 'strict', includeUntracked: membership === 'preservation', showAssumeUnchanged: !!rechecks,
    env: fixedGitEnv(), noOptionalLocks: true,
  });
  const records = list();
  rechecks?.push(() => {
    const current = list();
    if (records.length !== current.length || records.some((entry, i) => entry !== current[i])) {
      throw new Error(`Submodule index changed during capture: ${key}`);
    }
  });
  for (const record of records) {
    const { file: child, gitlink } = parseInputRecord(record, (f) => `${key}/${f}`);
    if (seen.has(child)) continue;
    seen.add(child);
    if (gitlink) entries.push(...expandGitlink(absolute, child, `${key}/${child}`, membership, rechecks));
    else entries.push({ key: `${key}/${child}`, absolute: path.join(absolute, child), deletedIn: absolute });
  }
  return entries;
}

/** What a gitlink path in `repository` holds, judged once for the fingerprint and for
 *  abandon's preservation alike (#352):
 *  - `other` — the path, or an ancestor on the way to it, is not a real directory inside
 *    the repository (a file, a symlink, a symlinked ancestor), so it is an ordinary input
 *    and Git never runs there;
 *  - `absent`, `uninitialized` (an empty directory — no Git may run in it or it would
 *    reach the superproject), or `stray` (files no commit describes, or a `.git` that does
 *    not make the directory its own repository);
 *  - `checkout` — a repository whose top level is exactly this directory. */
export function gitlinkCheckoutState(repository: string, file: string): 'absent' | 'other' | 'uninitialized' | 'stray' | 'checkout' {
  const dir = path.join(repository, file);
  // Every component from the repository down is lstat-ed, so a symlink anywhere on the
  // way — escaping the project or not — makes the path an ordinary input.
  let current = repository;
  for (const part of file.split('/')) {
    current = path.join(current, part);
    let stat;
    try { stat = lstatSync(current); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR') return 'absent';
      throw error;
    }
    if (!stat.isDirectory()) return 'other';
  }
  if (!existsSync(path.join(dir, '.git'))) return readdirSync(dir).length === 0 ? 'uninitialized' : 'stray';
  let top: string | null;
  try { top = gitReadOptional(dir, 'rev-parse', ['--show-toplevel']); } catch { top = null; }
  return top !== null && sameDirectory(top, dir) ? 'checkout' : 'stray';
}

/** Whether two paths name one directory, by identity rather than spelling: a
 *  case-insensitive filesystem keeps the index's case in one and the disk's in the other. */
function sameDirectory(a: string, b: string): boolean {
  const [left, right] = [statSync(a, { bigint: true }), statSync(b, { bigint: true })];
  // A filesystem reporting no inode numbers falls back to the native, case-resolving realpath.
  if (left.ino === 0n || right.ino === 0n) return realpathSync.native(a) === realpathSync.native(b);
  return left.dev === right.dev && left.ino === right.ino;
}

type DeletedInputKind = 'missing' | 'directory';

/** Tracked files a repository's work tree no longer holds, from its own index. */
function deletedInRepository(repository: string, kind: DeletedInputKind): Set<string> {
  const files = kind === 'missing'
    ? gitReadRecords(repository, 'ls-files', ['-z', '--deleted'])
    : gitPaths(repository, ['--no-optional-locks', 'diff', '--name-only', '--diff-filter=D', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', '-z', '--relative', '--'], fixedGitEnv(), GIT_READ_TIMEOUT_MS);
  return new Set(files.map((file) => path.join(repository, file)));
}

export { nonDirectoryAncestor, type AncestorKind } from './fs-utils.js';

/** Where a link text starts resolving and the components that follow it: an absolute text
 *  from its own root — a drive or UNC share stays one root, never a component — and a
 *  relative one from `from`, the directory holding the link. */
export function linkSteps(text: string, from: string, paths: typeof path = path): { start: string; parts: string[] } {
  const root = paths.isAbsolute(text) ? paths.parse(text).root : '';
  return { start: root === '' ? from : root, parts: text.slice(root.length).split(paths.sep === '\\' ? /[\\/]/ : '/') };
}

/** Loop guard only: a chain the platform cannot resolve is caught by the native comparison. */
const MAX_ROUTE_LINKS = 40;

/** Resolve the symlink `link` one component at a time, as the platform does — `..` climbs
 *  from what was already resolved, never lexically from the link text — returning its
 *  endpoint and every symlink passed on the way, the link itself excluded. A route the
 *  digest does not cover could switch the content the link reaches. */
function resolveRoute(link: string, file: string, relative: (absolute: string) => string): { target: string; route: string[] } {
  const route: string[] = [];
  const first = linkSteps(readlinkSync(link), path.dirname(link));
  let current = first.start;
  const pending = first.parts;
  while (pending.length > 0) {
    const part = pending.shift()!;
    if (part === '' || part === '.') continue;
    if (part === '..') { current = path.dirname(current); continue; }
    const next = path.join(current, part);
    let isLink: boolean;
    try { isLink = lstatSync(next).isSymbolicLink(); } catch (error) {
      throw new Error(`Symlink resolution stops at ${relative(next)} (${(error as NodeJS.ErrnoException).code ?? 'error'}): ${file}`);
    }
    if (!isLink) { current = next; continue; }
    if (route.push(next) > MAX_ROUTE_LINKS) throw new Error(`Symlink resolution loops at ${relative(next)}: ${file}`);
    const inner = linkSteps(readlinkSync(next), current);
    current = inner.start;
    pending.unshift(...inner.parts);
  }
  return { target: current, route };
}

/** The first entry beneath `dir`, in byte order and without following symlinks, that is
 *  not a represented input — or null when every one is. */
function firstUnrepresented(dir: string, represented: ReadonlySet<string>): string | null {
  const children = readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => Buffer.compare(Buffer.from(a.name), Buffer.from(b.name)));
  for (const child of children) {
    const absolute = path.join(dir, child.name);
    const found = child.isDirectory() ? firstUnrepresented(absolute, represented) : represented.has(absolute) ? null : absolute;
    if (found !== null) return found;
  }
  return null;
}

/** Porcelain v1 always emits repository-root paths; ls-files is cwd-relative.
 * Ordinary root projects need no extra subprocess. Nested/external-worktree
 * setups ask Git for the exact prefix, preserving embedded whitespace bytes.
 */
export function gitProjectPrefix(cwd: string, options: Pick<ExecFileSyncOptions, 'timeout' | 'killSignal'> = {}): string {
  if (existsSync(path.join(cwd, '.git')) && !process.env.GIT_DIR && !process.env.GIT_WORK_TREE) return '';
  return readGitProjectPrefix(cwd, options);
}

function readGitProjectPrefix(cwd: string, options: Pick<ExecFileSyncOptions, 'timeout' | 'killSignal'>): string {
  // Git can resolve a parent repository even when cwd contains an invalid .git directory.
  const raw = execFileSync('git', ['rev-parse', '--show-prefix'], {
    cwd,
    stdio: 'pipe',
    ...options,
  });
  const text = raw.toString('utf8');
  if (!Buffer.from(text).equals(raw) || !text.endsWith('\n')) throw new Error('Git project prefix cannot be represented losslessly');
  return text.slice(0, -1);
}

export function workTreePaths(cwd: string, membership: SnapshotMembership): { changed: string[]; deleted: Set<string>; bookkeeping: Set<string> } {
  const prefix = gitProjectPrefix(cwd);
  const relative = (file: string): string | null => file.startsWith(prefix) ? file.slice(prefix.length) : null;
  const records = gitPaths(cwd, ['status', '--porcelain=v1', '-z', ...(membership === 'index' ? ['--untracked-files=no', '--ignore-submodules=untracked'] : ['--untracked-files=all'])]);
  const changed = new Set<string>();
  const deleted = new Set<string>();
  const bookkeeping = new Set<string>();
  for (let i = 0; i < records.length; i++) {
    const record = records[i]!;
    const code = record.slice(0, 2);
    const file = relative(record.slice(3));
    if (record[2] !== ' ') throw new Error('Unsupported Git status record');
    if (file !== null && inEvidenceScope(file)) {
      changed.add(file);
      if (code.includes('D')) deleted.add(file);
    } else if (file !== null) bookkeeping.add(file);
    if (/[RC]/.test(code)) {
      const from = records[++i];
      if (from === undefined) throw new Error('Incomplete Git rename record');
      const localFrom = relative(from);
      if (localFrom !== null && inEvidenceScope(localFrom)) { changed.add(localFrom); deleted.add(localFrom); }
      else if (localFrom !== null) bookkeeping.add(localFrom);
    }
  }
  return { changed: [...changed].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))), deleted, bookkeeping };
}

/** One module's source digest (REQ-LIB-015), or why it cannot be computed. */
export interface ModuleDigest {
  digest: string | null;
  reason?: string;
}

export interface ModuleDigestOptions {
  knowledgePath: string;
  /** The Feature Specs directory (`{base_dir}/specs`), which archive writes after the gate. */
  specsPath: string;
  generatedArtifacts: readonly string[];
  /** The snapshot's inventory, or the error its capture failed with, when the caller has one;
   *  otherwise it is captured here. */
  inventory?: SourceInventory | Error;
  /** The modules to answer for; the work-tree recording still covers every module. */
  subset?: ReadonlySet<string>;
}

/** Project-relative POSIX forms of a never-lifted exclusion root: as spelled and as resolved,
 *  so a symlinked knowledge root excludes the directory it points at as well. */
function exclusionRoots(cwd: string, root: string): string[] {
  const roots = new Set([projectRelativePath(cwd, root)]);
  try { roots.add(projectRelativePath(realpathSync(cwd), realpathSync(root))); } catch { /* absent: spelled form only */ }
  return [...roots].filter((rel) => rel !== '' && !rel.startsWith('..'));
}

/** The indexed files under `pathspecs`; null when git cannot list them. */
function listPathspecs(cwd: string, pathspecs: readonly string[]): string[] | null {
  try { return readIndexEntries(cwd, { decoding: 'strict', pathspecs }).map((entry) => parseIndexRecord(entry).file); }
  catch { return null; }
}

/** Why a module with no supported path has no digest. The clamp has already dropped the paths that
 *  escape the project, so the reason points to the check that reads the map as written. */
function noSupportedPathReason(paths: readonly string[], specs: readonly ModulePathSpec[]): string {
  const refused = specs.flatMap((spec, i) => (spec.kind === 'refused' ? [`${paths[i]} (${spec.reason})`] : []));
  const named = refused.length === 0 ? '' : `: ${refused.join(', ')}`;
  return `module declares no supported source path inside the project${named} — see the unsupported-module-path check`;
}


/**
 * Each module's source digest (REQ-LIB-015, REQ-LIB-039, REQ-LIB-070): indexed files under
 * the module's paths, minus generated artifacts (lifted when they cover
 * every source file), the knowledge base, the Feature Specs and workflow bookkeeping; a clean
 * tracked file contributes its index entry, a changed one what git would record for it.
 * Attribution, nested-repository checks and the work-tree recording cover the whole map, so
 * every caller attributes a failure alike.
 */
export function collectModuleDigests(cwd: string, moduleMap: ModuleMap, options: ModuleDigestOptions): Map<string, ModuleDigest> {
  const wanted = moduleMap.modules.filter((m) => options.subset === undefined || options.subset.has(m.name));
  const unavailable = (reason: string) => new Map(wanted.map((m) => [m.name, { digest: null, reason }]));
  let inventory: SourceInventory;
  try { inventory = sharedInventory(cwd, options.inventory); } catch (error) {
    return unavailable(`source inventory unavailable: ${error instanceof Error ? error.message : String(error)}`);
  }
  const listed = [...inventory.entries.keys()];
  const never = [...exclusionRoots(cwd, options.knowledgePath), ...exclusionRoots(cwd, options.specsPath)];
  const outsideNever = (file: string) => !never.some((root) => pathspecCovers(root, file));
  const generatedSpecs = options.generatedArtifacts.map((spec) => classifyModulePathSpec(spec, cwd));
  const generatedRels = generatedSpecs.flatMap((spec) => (spec.kind === 'literal' ? [spec.rel] : []));
  const generatedGlobs = generatedSpecs.flatMap((spec) => (spec.kind === 'glob' ? [gitPathspec(spec)!] : []));
  // Listed once, when a module first asks; a listing git cannot answer lifts the exclusion (REQ-LIB-039).
  let generatedListed: Set<string> | null | undefined;
  const isGenerated = (file: string): boolean => {
    if (generatedListed === undefined) {
      const out = generatedGlobs.length > 0 ? listPathspecs(cwd, generatedGlobs) : [];
      generatedListed = out === null ? null : new Set(out);
    }
    return generatedListed !== null && (generatedRels.some((rel) => pathspecCovers(rel, file)) || generatedListed.has(file));
  };
  const inInventory = (file: string) => inventory.entries.has(file);
  let index: string | undefined;
  let membership: Map<string, RecordedEntry> | Error | undefined;
  // Which paths git would keep, recorded once and only when a decision reads a changed file.
  const keptByGit = (): Map<string, RecordedEntry> => {
    if (membership === undefined) {
      try { index = locateIndex(cwd); membership = recordMembership(cwd, index); } catch (error) {
        membership = error instanceof Error ? error : new Error(String(error));
      }
    }
    if (membership instanceof Error) throw membership;
    return membership;
  };
  const changed = (file: string) => inventory.changed.has(file) || inventory.changedBookkeeping.has(file);
  const checkoutReplacements = new Map<string, boolean>();
  const replacedByCheckout = (file: string): boolean => {
    if (!checkoutReplacements.has(file)) checkoutReplacements.set(file, inventory.entries.get(file)?.mode !== '160000' && gitlinkCheckoutState(cwd, file) === 'checkout');
    return checkoutReplacements.get(file)!;
  };
  const present = (file: string): boolean => {
    if (!changed(file) || keptByGit().has(file)) return true;
    if (replacedByCheckout(file)) throw new Error(`indexed path holds a nested repository: ${file}`);
    return false;
  };
  // An unchanged file settles it before any changed one is read, whatever the file order.
  const holdsAny = (files: readonly string[]) => files.some((file) => !changed(file)) || files.some(present);
  // A source file git would record keeps the generated-artifact exclusion in place.
  const isSource = (file: string) => outsideNever(file) && present(file);

  // module name → its files, or why they cannot be listed
  const claimed = new Map<string, string[] | string>();
  for (const m of moduleMap.modules) {
    const specs = m.paths.map((p) => classifyModulePathSpec(p, cwd));
    const rels = specs.flatMap((spec) => (spec.kind === 'literal' ? [spec.rel] : []));
    const globs = specs.flatMap((spec) => (spec.kind === 'glob' ? [gitPathspec(spec)!] : []));
    if (rels.length === 0 && globs.length === 0) { claimed.set(m.name, noSupportedPathReason(m.paths, specs)); continue; }
    try {
      // Literal paths filter the inventory; only globs need git's own listing.
      const globbed = globs.length > 0 ? listPathspecs(cwd, globs) : [];
      if (globbed === null) { claimed.set(m.name, 'git ls-files failed for the module paths'); continue; }
      const covered = (file: string) => rels.some((rel) => pathspecCovers(rel, file));
      const all = [...new Set([...listed.filter(covered), ...globbed.filter(inInventory)])];
      const kept = all.filter((file) => !isGenerated(file));
      // An exclusion that leaves no source file is lifted (REQ-LIB-039).
      const files = kept.some(isSource) ? kept : all;
      const bookkeeping = () => [...new Set([
        ...[...inventory.bookkeeping].filter(covered),
        ...globbed.filter((file) => !inEvidenceScope(file)),
      ])];
      // A source file git would record settles it; only without one are the excluded files read.
      if (!files.filter(outsideNever).some(present) && holdsAny([...files, ...bookkeeping()])) {
        claimed.set(m.name, 'every source file lies in the excluded knowledge base, Feature Specs or bookkeeping');
        continue;
      }
      claimed.set(m.name, files.filter(outsideNever));
    } catch (error) {
      claimed.set(m.name, `work tree cannot be recorded: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const ids = new Map<string, string>();
  const blocked = new Map<string, string>(); // file → why its content cannot be proved
  const toHash: string[] = [];
  for (const file of new Set([...claimed.values()].flatMap((v) => (typeof v === 'string' ? [] : v)))) {
    const entry = inventory.entries.get(file);
    if (entry?.mode === '160000') {
      const state = gitlinkCheckoutState(cwd, file);
      if (state === 'absent') continue;
      if (state === 'uninitialized') { ids.set(file, entry.oid!); continue; }
      if (state === 'stray') { blocked.set(file, `submodule checkout state cannot be determined: ${file}`); continue; }
      if (state === 'checkout') {
        const dir = path.join(cwd, file);
        try {
          if (gitRead(dir, 'status', ['--porcelain', '--untracked-files=no', '--ignore-submodules=untracked']).trim() !== '') {
            blocked.set(file, `submodule checkout holds uncommitted changes: ${file}`);
          } else ids.set(file, gitRead(dir, 'rev-parse', ['HEAD']).trim());
        } catch { blocked.set(file, `submodule checkout cannot be read: ${file}`); }
        continue;
      }
    }
    if (entry?.oid != null && entry.mode !== '160000' && !inventory.changed.has(file)) { ids.set(file, entry.oid); continue; }
    let found: RecordedEntry | undefined;
    try {
      found = keptByGit().get(file);
      if (found === undefined && replacedByCheckout(file)) throw new Error(`indexed path holds a nested repository: ${file}`);
    } catch (error) {
      blocked.set(file, `work tree cannot be recorded: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (found === undefined) continue; // git would record its deletion
    // `git add` turns a nested repository with a commit into a gitlink the index never held.
    if (found.mode === '160000' && entry?.mode !== '160000') { blocked.set(file, `untracked nested repository: ${file}`); continue; }
    // An entry git left as the index holds it (an unsearchable directory) keeps its id.
    if (entry?.mode === found.mode && entry.oid === found.oid) ids.set(file, found.oid);
    else toHash.push(file);
  }
  if (toHash.length > 0) {
    try {
      const recorded = recordObjectIds(cwd, index!, toHash);
      for (const file of toHash) {
        const found = recorded.get(file);
        if (found !== undefined) ids.set(file, found.oid);
      }
    } catch (error) {
      const reason = `work tree cannot be recorded: ${error instanceof Error ? error.message : String(error)}`;
      for (const file of toHash) blocked.set(file, reason);
    }
  }

  const result = new Map<string, ModuleDigest>();
  for (const m of wanted) {
    const files = claimed.get(m.name)!;
    if (typeof files === 'string') { result.set(m.name, { digest: null, reason: files }); continue; }
    const block = files.map((file) => blocked.get(file)).find((why) => why !== undefined);
    if (block !== undefined) { result.set(m.name, { digest: null, reason: block }); continue; }
    const entries: SourceDigestEntry[] = files.filter((file) => ids.has(file)).map((file) => ({ path: file, id: ids.get(file)! }));
    result.set(m.name, { digest: moduleSourceDigest(entries) });
  }
  return result;
}

export type ChangeState = InputSnapshot;

export interface TestInputContext {
  config: ProspecConfig;
  configBytes: Buffer;
  command: string | null;
}

function byteSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}

function validateEvidenceConfig(cwd: string, context: TestInputContext): void {
  if (!readFileSync(path.join(cwd, '.prospec.yaml')).equals(context.configBytes)) {
    throw new Error('Configuration changed during test input capture');
  }
}

function observeChangeDiff(cwd: string, context: TestInputContext) {
  const base = context.config.test_evidence?.base;
  if (!base || !/^refs\/(heads|remotes)\//.test(base)) throw new Error('A full branch ref is required for change evidence');
  validateEvidenceConfig(cwd, context);
  const query = (...args: string[]) => execFileSync('git', ['--no-optional-locks', ...args], {
    cwd, stdio: 'pipe', timeout: GIT_READ_TIMEOUT_MS, maxBuffer: GIT_CAPTURE_MAX_BUFFER,
  }).toString('utf8').trimEnd();
  query('check-ref-format', base);
  const [shallow, head] = query('rev-parse', '--is-shallow-repository', '--verify', 'HEAD^{commit}').split('\n');
  if (shallow !== 'false' || !head) throw new Error('Change evidence requires a non-shallow repository with HEAD');
  const [name, tip, type, target] = query('for-each-ref', '--format=%(refname)%00%(objectname)%00%(objecttype)%00%(symref)', '--count=1', '--', base).split('\0');
  if (name !== base || !tip || type !== 'commit' || target !== '') throw new Error(`Expected a direct commit ref: ${base}`);
  const ancestor = query('merge-base', '--all', head, tip);
  if (!/^[0-9a-f]+$/.test(ancestor)) throw new Error(`Expected a unique merge base with ${base}`);
  const diff = gitPaths(cwd, ['--no-optional-locks', 'diff', '--relative', '--name-only', '-z', '--no-renames',
    '--no-ext-diff', '--no-textconv', '--ignore-submodules=untracked', ancestor, '--', '.'], undefined, GIT_READ_TIMEOUT_MS);
  return { base, head, tip, ancestor, paths: byteSorted(diff.filter(inEvidenceScope)) };
}

type Projection = NonNullable<EvidenceStates['forChange']>;
interface LinkRoute { route: string[]; target: string; directory: boolean }

function unavailableChange(reason: string, clean: boolean | null): ChangeEvidenceStates {
  const state = (fingerprintVersion: string): TestInputState => ({
    digest: null, clean, reason, identity: { fingerprintVersion, scope: CHANGE_EVIDENCE_SCOPE },
  });
  return { review: state(CHANGE_REVIEW_FINGERPRINT_VERSION), test: state(CHANGE_TEST_FINGERPRINT_VERSION) };
}

// Recursive ls-files hides active checkout roots. Match nested roots in isolated
// indexes by depth, since Git cannot index both a parent and its descendants.
function nestedRootMatches(cwd: string, gitlinks: readonly string[], pattern: string, head: string): string[] {
  const levels = new Map<number, string[]>();
  const links = new Set(gitlinks);
  for (const root of gitlinks) {
    let depth = 0;
    for (let i = root.indexOf('/'); i !== -1; i = root.indexOf('/', i + 1)) {
      if (links.has(root.slice(0, i))) depth++;
    }
    if (!depth) continue;
    if (!levels.has(depth)) levels.set(depth, []);
    levels.get(depth)!.push(root);
  }
  if (!levels.size) return [];
  const prefix = gitCaptureBytes(cwd, ['--no-optional-locks', 'rev-parse', '--show-prefix'], {
    timeout: GIT_READ_TIMEOUT_MS,
  }).toString('utf8').trimEnd();
  const matches: string[] = [];
  for (const roots of levels.values()) {
    const input = roots.map(root => `160000 ${head}\t${prefix}${root}\0`).join('');
    const index = recordIntoIndexCopy(cwd, { roots, pattern }, 'update-index', ['-z', '--index-info'], { input });
    matches.push(...index.keys());
  }
  return matches;
}

function changeModules(cwd: string, before: string | null, after: string | null, recheckIndex: () => void, gitlinks: readonly string[], head: string,
  glob = (patterns: string[]) => listPathspecs(cwd, patterns)) {
  const maps = new Map<string, ModuleMap>();
  const globs = new Map<string, string[] | null>();
  const pathsFor = (raw: string | null, name: string) => {
    if (raw === null) throw new Error(`Cannot read module-map.yaml for ${name}`);
    if (!maps.has(raw)) maps.set(raw, ModuleMapSchema.parse(parseYaml(raw)));
    const entries = maps.get(raw)!.modules.filter((entry) => entry.name === name);
    if (entries.length !== 1) throw new Error(`Expected one module named ${name} in module-map.yaml`);
    const paths = byteSorted(entries[0]!.paths);
    if (!paths.length || paths.some((p) => !p.trim())) throw new Error(`Empty module paths for ${name}`);
    return paths;
  };
  return (related: unknown, files: ReadonlyMap<string, string>, selected: Set<string>) => {
    if (!Array.isArray(related) || related.some((name) => typeof name !== 'string' || !name.trim())) {
      throw new Error('Change evidence requires an explicit related_modules list');
    }
    return byteSorted(related).map((name) => {
      const paths = pathsFor(before, name);
      if (before !== after && JSON.stringify(pathsFor(after, name)) !== JSON.stringify(paths)) {
        throw new Error(`Module paths changed during capture: ${name}`);
      }
      for (const raw of paths) {
        const spec = classifyModulePathSpec(raw, cwd);
        if (spec.kind === 'refused') throw new Error(`Unsupported module path in ${name}: ${raw} (${spec.reason})`);
        if (spec.kind === 'literal') {
          for (const file of files.keys()) if (pathspecCovers(spec.rel, file)) selected.add(file);
        } else {
          const pattern = gitPathspec(spec)!;
          if (!globs.has(pattern)) {
            // A failed recursive lookup or index recheck must not be retried within this capture.
            globs.set(pattern, null);
            const matches = glob([pattern]);
            if (matches && gitlinks.length) {
              // Recursive listings omit active roots and silently skip inactive checkouts.
              const recursive = (pathspecs?: string[]) => readIndexEntries(cwd, {
                decoding: 'strict', recurseSubmodules: true, pathspecs,
              }).map((record) => parseIndexRecord(record).file);
              matches.push(...recursive([pattern]), ...nestedRootMatches(cwd, gitlinks, pattern, head));
              const covered = new Set([...recursive(), ...gitlinks]);
              for (const file of files.keys()) {
                if (!covered.has(file)) throw new Error(`Cannot prove recursive glob coverage for ${file}`);
              }
            }
            // A late glob must describe the same index as the captured bytes.
            recheckIndex();
            globs.set(pattern, matches);
          }
          const members = globs.get(pattern);
          if (!members) throw new Error(`Could not list module path in ${name}: ${raw}`);
          for (const file of members) if (files.has(file)) selected.add(file);
        }
      }
      return { name, paths };
    });
  };
}

function updateFrame(target: ReturnType<typeof createHash>, data: string | Buffer): void {
  const bytes = typeof data === 'string' ? Buffer.from(data) : data;
  const length = Buffer.alloc(8); length.writeBigUInt64BE(BigInt(bytes.length));
  target.update(length).update(bytes);
}

function regularFileFrames(frame: (data: string | Buffer) => void, file: string, executable: boolean, bytes: Buffer): void {
  frame(file); frame('regular'); frame(executable ? 'executable' : 'plain'); frame(bytes);
}

export function projectHistoricalInputs(
  cwd: string, context: TestInputContext, paths: string[], tree: HistoricalTree, name: string, related: unknown,
): ChangeEvidenceStates {
  if (!tree.read('.prospec.yaml')?.equals(context.configBytes)) throw new Error('Historical configuration differs');
  const map = path.join(resolveBasePaths(context.config, cwd).knowledgePath, 'module-map.yaml');
  const raw = Array.isArray(related) && related.length
    ? tree.read(path.relative(cwd, map).split(path.sep).join('/'))?.toString('utf8') ?? null : null;
  const modules = changeModules(cwd, raw, raw, () => {}, [], '', tree.glob);
  const files = new Map<string, string>();
  for (const file of tree.entries.keys()) if (inEvidenceScope(file)) files.set(file, '');
  const materialize = (members: string[]) => {
    tree.prefetch?.(members);
    for (const file of members) {
      const bytes = tree.read(file);
      const mode = tree.entries.get(file)?.mode;
      if (!bytes || (mode !== '100644' && mode !== '100755')) throw new Error(`Unsupported historical input: ${file}`);
      const hash = createHash('sha256');
      regularFileFrames(data => updateFrame(hash, data), file, mode === '100755', bytes);
      files.set(file, hash.digest('hex'));
    }
  };
  const diff = { base: context.config.test_evidence!.base!, paths };
  return projectChangeInputs(context, diff, modules, files, new Map(), [], true, materialize)(name, related);
}

function projectChangeInputs(
  context: TestInputContext, diff: Pick<ReturnType<typeof observeChangeDiff>, 'base' | 'paths'>,
  modules: ReturnType<typeof changeModules>, files: ReadonlyMap<string, string>,
  links: ReadonlyMap<string, LinkRoute>, gitlinks: readonly string[], clean: boolean, materialize?: (files: string[]) => void,
): Projection {
  const dependencies = byteSorted(context.config.test_evidence?.dependencies ?? []);
  for (const file of dependencies) {
    if (!files.has(file) || gitlinks.includes(file)) throw new Error(`Missing dependency file: ${file}`);
  }
  return (name, related) => {
    try {
      const selected = new Set([...dependencies, ...diff.paths.filter((file) => files.has(file))]);
      const declarations = modules(related, files, selected);
      // Set iteration visits newly reached links once, even for directory cycles.
      for (const file of selected) {
        const link = links.get(file);
        if (link) {
          for (const via of link.route) selected.add(via);
          if (!link.directory) selected.add(link.target);
        }
        const directory = link?.directory ? link.target : gitlinks.includes(file) ? file : undefined;
        if (directory !== undefined) {
          for (const child of files.keys()) if (pathspecCovers(directory, child)) selected.add(child);
        }
      }
      const enclosing = gitlinks.filter((root) => [...selected].some((file) => pathspecCovers(root, file)));
      const members = byteSorted([...selected, ...enclosing]);
      materialize?.(members);
      const scopeDigest = createHash('sha256').update(JSON.stringify({
        scope: CHANGE_EVIDENCE_SCOPE, name, base: diff.base, diff: diff.paths, declarations, dependencies,
        members, gitlinks: enclosing, links: members.filter((file) => links.has(file)).map((file) => [file, links.get(file)]),
      })).digest('hex');
      const fingerprint = (fingerprintVersion: string): TestInputState => {
        const hash = createHash('sha256');
        updateFrame(hash, fingerprintVersion); updateFrame(hash, CHANGE_EVIDENCE_SCOPE); updateFrame(hash, scopeDigest);
        updateFrame(hash, context.configBytes);
        const identity: TestEvidenceIdentity = { fingerprintVersion, scope: CHANGE_EVIDENCE_SCOPE, scopeDigest };
        if (fingerprintVersion === CHANGE_TEST_FINGERPRINT_VERSION) {
          identity.testPolicy = { version: 2, scope_digest: scopeDigest };
          updateFrame(hash, JSON.stringify(context.command));
        }
        for (const file of members) {
          const digest = files.get(file);
          if (!digest) throw new Error(`Missing linked input: ${file}`);
          updateFrame(hash, digest);
        }
        return { digest: hash.digest('hex'), clean, identity };
      };
      return { review: fingerprint(CHANGE_REVIEW_FINGERPRINT_VERSION), test: fingerprint(CHANGE_TEST_FINGERPRINT_VERSION) };
    } catch (error) {
      return unavailableChange(error instanceof Error ? error.message : String(error), clean);
    }
  };
}

function validateExcludedTopology(root: string): void {
  let stat;
  try { stat = lstatSync(root); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  if (!stat.isDirectory() && !stat.isFile()) throw new Error(`Unsupported Knowledge exclusion topology: ${root}`);
  if (stat.isDirectory()) {
    for (const child of readdirSync(root)) validateExcludedTopology(path.join(root, child));
  }
}

const EXCLUSION_WAY_OUT = ' — set test_evidence.exclude_knowledge: false in .prospec.yaml to use the repository-input policy';

/** Hash the working-tree content of the selected members. */
export function computeEvidenceStates(cwd: string, context?: TestInputContext, membership: SnapshotMembership = 'index'): EvidenceStates {
  // Without a configuration context there is nothing to resolve: no exclusion, no reuse.
  const settings = context ? resolveTestEvidenceSettings(context.config) : undefined;
  const enabled = settings !== undefined && settings.knowledgeExclusion !== 'off';
  const change = settings?.scope === 'change' ? context : undefined;
  const fileDigests = new Map<string, string>();
  const links = new Map<string, LinkRoute>();
  let diff: ReturnType<typeof observeChangeDiff> | undefined;
  let mapBefore: string | null = null;
  let identity: TestEvidenceIdentity = enabled
    ? { fingerprintVersion: TEST_FINGERPRINT_VERSION, scope: TEST_EVIDENCE_SCOPE }
    : { fingerprintVersion: FINGERPRINT_VERSION, scope: EVIDENCE_SCOPE };
  let policy: KnowledgeTestPolicy | undefined;
  let testReason: string | undefined;
  let inventory: SourceInventory | undefined;
  const testHash = enabled ? createHash('sha256') : undefined;
  const describeError = (error: unknown): string => error instanceof Error ? error.message : String(error);
  // A project that never set the key is told how to leave an exclusion it cannot prove (REQ-TYPES-115).
  const blockExclusion = (reason: string): void => {
    testReason ??= settings?.knowledgeExclusion === 'default' ? `${reason}${EXCLUSION_WAY_OUT}` : reason;
  };
  const inputPath = (file: string): string => {
    try { return path.relative(cwd, realpathSync.native(path.resolve(cwd, file))).split(path.sep).join('/'); }
    catch (error) {
      // ENOTDIR: a file now stands where a parent directory was, so the member is absent too.
      const { code } = error as NodeJS.ErrnoException;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') blockExclusion(describeError(error));
      return file;
    }
  };
  const excluded = (file: string): boolean => {
    if (policy === undefined) return false;
    const excludedRoot = policy.excluded_path;
    return [file, inputPath(file)].some((candidate) => candidate === excludedRoot || candidate.startsWith(`${excludedRoot}/`));
  };
  const validatePolicy = (): void => {
    if (!context || !enabled) return;
    validateEvidenceConfig(cwd, context);
    let current: KnowledgeTestPolicy | undefined;
    try { current = resolveTestEvidencePolicy(context.config, cwd); }
    catch (error) { return blockExclusion(describeError(error)); }
    if (policy !== undefined && JSON.stringify(current) !== JSON.stringify(policy)) {
      throw new Error('Knowledge exclusion changed during test input capture');
    }
    policy = current;
    if (policy === undefined) return blockExclusion('Knowledge exclusion policy is unavailable');
    identity = { ...identity, testPolicy: policy };
    try { validateExcludedTopology(path.join(cwd, policy.excluded_path)); }
    catch (error) { blockExclusion(describeError(error)); }
  };
  const validateTest = (validate: () => void): void => {
    try { validate(); } catch (error) { testReason ??= describeError(error); }
  };
  try {
    cwd = realpathSync(cwd);
    validateTest(validatePolicy);
    if (change) validateTest(() => {
      mapBefore = readModuleMapRaw(resolveBasePaths(change.config, cwd).knowledgePath);
      diff = observeChangeDiff(cwd, change);
    });
    const { files, gitlinks, index, bookkeeping } = inputFiles(cwd, membership, !!change);
    const state = workTreePaths(cwd, membership);
    const validateMembership = (candidate: ReturnType<typeof workTreePaths>): void => {
      const added = addedDuringCapture(candidate, index);
      if (added !== undefined) throw new Error(`Input membership changed during capture: ${added}`);
      if (JSON.stringify(candidate.changed) !== JSON.stringify(state.changed)
        || candidate.deleted.size !== state.deleted.size
        || [...candidate.deleted].some((file) => !state.deleted.has(file))) {
        throw new Error('Input membership changed during capture');
      }
    };
    validateMembership(state);
    inventory = { entries: index, changed: new Set(state.changed), changedBookkeeping: state.bookkeeping, bookkeeping };
    const entries: SnapshotEntry[] = [];
    const rechecks = change ? new Array<() => void>() : undefined;
    for (const file of files) {
      const absolute = path.resolve(cwd, file);
      if (gitlinks.has(file)) {
        const expanded = expandGitlink(cwd, file, file, membership, rechecks);
        // A gitlink path holding something other than a checkout stays a superproject input.
        if (expanded.length === 1 && expanded[0]!.gitlink === undefined) entries.push({ key: file, absolute });
        else entries.push(...expanded);
      } else entries.push({ key: file, absolute });
    }
    entries.sort((a, b) => Buffer.compare(Buffer.from(a.key), Buffer.from(b.key)));
    const represented = new Set(entries.filter((entry) => entry.gitlink === undefined).map((entry) => entry.absolute));
    const hash = createHash('sha256');
    let retain = false;
    let fileHash: ReturnType<typeof createHash> | undefined;
    const frame = (data: string | Buffer): void => {
      updateFrame(hash, data);
      if (retain && testHash) updateFrame(testHash, data);
      if (fileHash) updateFrame(fileHash, data);
    };
    frame(FINGERPRINT_VERSION); frame(EVIDENCE_SCOPE);
    if (testHash && policy && context) {
      updateFrame(testHash, TEST_FINGERPRINT_VERSION); updateFrame(testHash, TEST_EVIDENCE_SCOPE);
      updateFrame(testHash, JSON.stringify(policy)); updateFrame(testHash, context.configBytes);
      updateFrame(testHash, JSON.stringify(context.command));
    }
    // Confirm deletion against a second observation, not an index-dependent tombstone.
    // One pair of observations per repository (and, in a submodule, per omission kind), taken
    // by its first omission, serves every later one: a path both report deleted and lstat
    // still finds absent or a directory was so at both reads.
    const ancestors = new Map<string, AncestorKind>();
    let confirmed: ReturnType<typeof workTreePaths> | undefined;
    const confirmDeleted = (file: string): void => {
      if (confirmed === undefined) { confirmed = workTreePaths(cwd, membership); validateMembership(confirmed); }
      if (!confirmed.deleted.has(file)) throw new Error(`Input disappeared during capture: ${file}`);
    };
    const submoduleObservations = { missing: new Map<string, [Set<string>, Set<string>]>(), directory: new Map<string, [Set<string>, Set<string>]>() };
    const observedIn = (repository: string, kind: DeletedInputKind): [Set<string>, Set<string>] => {
      const cache = submoduleObservations[kind];
      let observed = cache.get(repository);
      if (!observed) cache.set(repository, observed = [deletedInRepository(repository, kind), deletedInRepository(repository, kind)]);
      return observed;
    };
    const relative = (absolute: string): string => path.relative(cwd, absolute).split(path.sep).join('/');
    const confirmOmitted = (file: string, absolute: string, kind: DeletedInputKind, repository?: string): void => {
      const reported = repository === undefined ? state.deleted.has(file) : observedIn(repository, kind)[0].has(absolute);
      // An assume-unchanged entry hides a stable directory replacement from Git; that is no race.
      if (!reported) {
        throw new Error(kind === 'directory' ? `indexed path holds a directory Git does not report deleted: ${file}` : `Input disappeared during capture: ${file}`);
      }
      if (repository === undefined) confirmDeleted(file);
      else if (!observedIn(repository, kind)[1].has(absolute)) throw new Error(`Input disappeared during capture: ${file}`);
    };
    for (const { key: file, absolute, gitlink, deletedIn: repository } of entries) {
      retain = enabled && !excluded(file);
      if (change) fileHash = createHash('sha256');
      if (gitlink !== undefined) {
        frame(file); frame('gitlink'); frame(gitlink);
        if (fileHash) fileDigests.set(file, fileHash.digest('hex'));
        continue;
      }
      const replaced = nonDirectoryAncestor(cwd, file, ancestors);
      if (replaced !== null) {
        if (repository !== undefined || !state.deleted.has(file)) {
          throw new Error(`Input lies beneath ${replaced}, which is not a directory: ${file}`);
        }
        confirmDeleted(file);
        continue;
      }
      let stat;
      try { stat = lstatSync(absolute); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        if (repository === undefined && !state.deleted.has(file)) throw error;
        confirmOmitted(file, absolute, 'missing', repository);
        continue;
      }
      if (membership === 'index' && stat.isDirectory()) {
        const owner = repository ?? cwd;
        if (gitlinkCheckoutState(owner, path.relative(owner, absolute).split(path.sep).join('/')) === 'checkout') {
          throw new Error(`indexed path holds a nested repository: ${file}`);
        }
        confirmOmitted(file, absolute, 'directory', repository);
        continue;
      }
      if (!stat.isFile() && !stat.isSymbolicLink()) throw new Error(`Unsupported input kind: ${file}`);
      if (stat.isSymbolicLink()) {
        frame(file); frame('symlink'); frame('link');
        const { target, route } = resolveRoute(absolute, file, relative);
        let confirmedByPlatform: boolean;
        try { confirmedByPlatform = realpathSync.native(target) === realpathSync.native(absolute); } catch (error) {
          throw new Error(`Symlink resolves to ${relative(target)}, which the platform cannot confirm (${(error as NodeJS.ErrnoException).code ?? 'error'}): ${file}`);
        }
        if (!confirmedByPlatform) throw new Error(`Symlink resolves to ${relative(target)}, not where the platform does: ${file}`);
        const unhashed = route.find((passed) => !represented.has(passed));
        if (unhashed !== undefined) {
          throw new Error(`Symlink resolves through ${relative(unhashed)}, which is not a represented input: ${file}`);
        }
        const directory = lstatSync(target).isDirectory();
        if (change) links.set(file, { route: route.map(relative), target: relative(target), directory });
        if (!represented.has(target) && !(directory && isContainedPath(target, cwd))) {
          throw new Error(`Symlink target is outside represented inputs: ${file}`);
        }
        if (directory) {
          let unrepresented: string | null;
          try { unrepresented = firstUnrepresented(target, represented); } catch (error) {
            const failed = error as NodeJS.ErrnoException;
            throw new Error(`Symlink target cannot be read at ${relative(failed.path ?? target)} (${failed.code ?? 'error'}): ${file}`);
          }
          if (unrepresented !== null) {
            throw new Error(`Symlink target is outside represented inputs: ${file} (${relative(unrepresented)})`);
          }
        }
        const holdsExclusion = (): boolean => {
          const linked = inputPath(file);
          return linked === '' || policy!.excluded_path.startsWith(`${linked}/`);
        };
        if (enabled && (excluded(file) || excluded(path.relative(cwd, target).split(path.sep).join('/')) || (directory && policy !== undefined && holdsExclusion()))) {
          blockExclusion(`Symlink crosses Knowledge exclusion: ${file}`);
        }
        frame(readlinkSync(absolute, { encoding: 'buffer' }));
      } else regularFileFrames(frame, file, (stat.mode & 0o111) !== 0, readFileSync(absolute));
      const after = lstatSync(absolute);
      if (stat.ino !== after.ino || stat.mode !== after.mode || stat.size !== after.size || stat.mtimeMs !== after.mtimeMs || stat.ctimeMs !== after.ctimeMs) {
        throw new Error(`Input changed during capture: ${file}`);
      }
      if (fileHash) fileDigests.set(file, fileHash.digest('hex'));
    }
    const expandedLinks = entries.filter((entry) => entry.gitlink !== undefined).map((entry) => entry.key);
    const gitlinkKeys = [...new Set([...expandedLinks, ...gitlinks])];
    const repository = { digest: hash.digest('hex'), clean: state.changed.length === 0, ...(gitlinkKeys.length > 0 ? { gitlinks: gitlinkKeys } : {}) };
    if (change) {
      let project: Projection | undefined;
      let mergeBasis: EvidenceStates['mergeBasis'];
      let replay: EvidenceStates['replay'];
      validateTest(() => {
        if (!diff) return;
        if (JSON.stringify(diff) !== JSON.stringify(observeChangeDiff(cwd, change))) {
          throw new Error('HEAD, base ref or diff changed during change input capture');
        }
        const recheckIndex = () => {
          const current = inputFiles(cwd, membership, true);
          if (JSON.stringify([...current.index]) !== JSON.stringify([...index])) throw new Error('Index changed during change input capture');
          for (const recheck of rechecks ?? []) recheck();
        };
        recheckIndex();
        const mapAfter = readModuleMapRaw(resolveBasePaths(change.config, cwd).knowledgePath);
        const modules = changeModules(cwd, mapBefore, mapAfter, recheckIndex, expandedLinks, diff.head);
        const observed = diff;
        const projectWith = (paths: string[]) => projectChangeInputs(change, { ...observed, paths },
          modules, fileDigests, links, expandedLinks, repository.clean);
        project = projectWith(diff.paths);
        if (settings?.mergeReuse) {
          const { head, tip, ancestor, paths } = observed;
          mergeBasis = { head, tip, ancestor, paths };
          replay = (name, related, original) => projectWith(byteSorted([...paths, ...original]))(name, related);
        }
      });
      const missing = unavailableChange(testReason ?? 'Change evidence requires a target', repository.clean);
      return { repository, test: missing.test, forChange: project ?? (() => missing), inventory, mergeBasis, replay };
    }
    if (policy && gitlinkKeys.some((file) => excluded(file) || policy!.excluded_path.startsWith(`${inputPath(file)}/`))) {
      blockExclusion('Knowledge exclusion intersects a Git submodule');
    }
    validateTest(validatePolicy);
    // Full-run reuse rides the state, never the identity (REQ-TYPES-121), and only under the
    // repository-input identity: the Knowledge-exclusion identity has its own reuse.
    const reuseFlag = settings?.fullRunReuse ? { fullRunReuse: true as const } : {};
    const test: TestInputState = testReason !== undefined
      ? { digest: null, clean: repository.clean, identity, reason: testReason }
      : { ...repository, digest: testHash ? testHash.digest('hex') : repository.digest, identity, ...reuseFlag };
    return { repository, test, ...(inventory === undefined ? {} : { inventory }) };
  } catch (error) {
    const repository = { digest: null, clean: null, reason: describeError(error) };
    if (change) {
      const missing = unavailableChange(repository.reason, null);
      return { repository, test: missing.test, forChange: () => missing, ...(inventory === undefined ? {} : { inventory }) };
    }
    return { repository, test: { ...repository, identity }, ...(inventory === undefined ? {} : { inventory }) };
  }
}


export function computeChangeState(cwd: string, membership: SnapshotMembership = 'index'): ChangeState {
  return computeEvidenceStates(cwd, undefined, membership).repository;
}

export function computeTestState(cwd: string, context?: TestInputContext): TestInputState {
  return computeEvidenceStates(cwd, context).test;
}

export function computeChangeDigest(cwd: string): string | null {
  return computeChangeState(cwd).digest;
}

/** Git cleanliness is diagnostic only; it never proves prior evidence current. */
export function computeWorkingTreeClean(cwd: string): boolean | null {
  return computeChangeState(cwd).clean;
}

/** Working-tree changed paths for attribution and preservation. */
export function changedPathsFromWorkTree(cwd: string): string[] | null {
  try { return workTreePaths(cwd, 'preservation').changed; } catch { return null; }
}

/**
 * Collect review-provenance facts for every change in `.prospec/changes/`
 * (REQ-LIB-024). Mirrors collectTaskStates' change enumeration. Each change
 * carries its status/scale and the digest recorded by `--record-review`, plus
 * its scoped capture when configured. A missing Git repository or changes
 * directory skips the check.
 */
export function collectReviewProvenance(
  cwd: string,
  digest: string | null,
  /** The one whole-tree clean signal. Defaults to computing it (mirroring
   *  collectTestProvenance's probe default) so any caller is correct; check.service
   *  computes it once and passes it into both provenance collectors. */
  workingTreeClean: boolean | null = computeWorkingTreeClean(cwd),
  /** The one work-tree probe. Defaults to probing so any caller is correct;
   *  check.service computes it once and shares it across the git-backed collectors. */
  inWorkTree: boolean = isGitWorkTree(cwd),
  forChange?: EvidenceStates['forChange'],
  archive?: ArchiveInputSet,
): ReviewProvenanceSource {
  if (!inWorkTree) {
    return {
      available: false,
      reason: 'source unavailable: not a git repository',
      current_digest: null,
      working_tree_clean: null,
      changes: [],
    };
  }
  const changesDir = path.resolve(cwd, '.prospec/changes');
  if (!existsSync(changesDir)) {
    return {
      available: false,
      reason: 'source unavailable: .prospec/changes/ not found (not version-controlled)',
      current_digest: null,
      working_tree_clean: null,
      changes: [],
    };
  }
  const current_digest = digest;
  const changes: ReviewProvenanceChange[] = [];
  for (const entry of enumerateChangeMetadata(changesDir, cwd, archive)) {
    // unparseable metadata — skip this change, never fabricate a finding
    if (entry.meta === null) continue;
    const prov = entry.meta.review_provenance as Record<string, unknown> | undefined;
    const scoped = forChange?.(entry.name, entry.meta.related_modules).review;
    const recorded = prov && readEvidenceIdentity(prov);
    changes.push({
      name: entry.name,
      source_path: entry.source_path,
      status: readString(entry.meta.status),
      scale: readString(entry.meta.scale),
      ...(scoped && { scoped, scope_changed: recorded?.scopeDigest !== scoped.identity.scopeDigest }),
      version_supported: !!recorded && recognizedEvidenceScope(recorded, 'review') === (scoped ? CHANGE_EVIDENCE_SCOPE : EVIDENCE_SCOPE),
      recorded_digest: prov && typeof prov.digest === 'string' ? prov.digest : null,
      backfill_draft_present: existsSync(
        path.join(changesDir, entry.name, 'backfill-draft.md'),
      ),
    });
  }
  return { available: true, current_digest, working_tree_clean: workingTreeClean, changes };
}

/**
 * Collect delta-spec-provenance facts for every change in `.prospec/changes/`
 * (REQ-LIB-045). Each change fingerprints its own `delta-spec.md`.
 *
 * Deliberately NOT gated on being a git repository — the fingerprint hashes bytes,
 * so it is just as meaningful outside one, and requiring git here would skip the
 * gate in exactly the environments (fresh clone, export) where a stale landing
 * block is most likely to go unnoticed. Only a missing `.prospec/changes/` makes
 * the source unavailable; a change that carries no delta-spec is flagged per change
 * so the evaluator can skip it, because marking the whole source unavailable for
 * one quick change would blind the gate to every other change beside it.
 */
export function collectDeltaSpecProvenance(cwd: string, archive?: ArchiveInputSet): DeltaSpecProvenanceSource {
  const changesDir = path.resolve(cwd, '.prospec/changes');
  if (!existsSync(changesDir)) {
    return {
      available: false,
      reason: 'source unavailable: .prospec/changes/ not found (not version-controlled)',
      changes: [],
    };
  }
  const changes: DeltaSpecProvenanceChange[] = [];
  for (const entry of enumerateChangeMetadata(changesDir, cwd, archive)) {
    // unparseable metadata — metadata-completeness owns that finding, not this one
    if (entry.meta === null) continue;
    const changeDir = path.join(changesDir, entry.name);
    const inputs = archive && acceptedInputs(archive, entry.name);
    const prov = entry.meta.delta_spec_provenance as { digest?: unknown } | undefined;
    changes.push({
      name: entry.name,
      source_path: entry.source_path,
      status: readString(entry.meta.status),
      scale: readString(entry.meta.scale),
      recorded_digest: prov && typeof prov.digest === 'string' ? prov.digest : null,
      current_digest: computeDeltaSpecDigest(changeDir, inputs),
      delta_spec_present: inputs ? !!inputs['delta-spec.md'] : existsSync(path.join(changeDir, 'delta-spec.md')),
      backfill_draft_present: existsSync(path.join(changeDir, 'backfill-draft.md')),
    });
  }
  return { available: true, changes };
}

/** One MODIFIED or REMOVED delta-spec entry the landing-fidelity check assesses. */
export interface LandingFidelityEntry {
  change: string;
  /** repo-relative delta-spec.md path — the finding anchor. */
  source_path: string;
  reqId: string;
  feature: string;
  /** Whether the declared `**Feature:**` actually hosts this REQ id. A non-`resolved`
   *  verdict is a routing-header misplacement the check fails on (issue #211) — the
   *  same verdict the archive write path refuses on, from one shared classifier. */
  resolution: RoutingResolution;
  /** `**Spec:**` landing body; `''` when the entry carries no Spec block. */
  landing: string;
  /** The current trust-zone REQ body the landing would overwrite verbatim; null
   *  when the REQ has no resolvable existing body (ADDED-like) or no Spec block —
   *  either way the entry is excluded from the drop comparison. */
  existingBody: string | null;
  /** Bullets declared under `**Dropped:**`, parsed with the same collector the
   *  drop diff uses so keys match. */
  declared: Bullet[];
  /** True when `**Dropped:**` carries non-empty content — drives the prose-"none"
   *  warning when it nonetheless parses to zero list items. */
  droppedBlockPresent: boolean;
  /** Set when the `**Spec:**` label is present but its block holds no content — the
   *  verdict the archive write path refuses on (issue #409); null otherwise. */
  emptySpec: EmptyLandingBlock | null;
}

/** Unlike its provenance sibling there is no per-change digest here: the check
 *  compares each MODIFIED entry's landing block against the body it would replace. */
export interface DeltaSpecLandingFidelitySource {
  available: boolean;
  reason?: string;
  /** Every change whose delta-spec was read — the `subjects` a per-change gate
   *  keys on. Wider than the changes that produced `entries`: an ADDED-only
   *  delta-spec is read, graded clean, and must not read as "never looked at". */
  changes: string[];
  entries: LandingFidelityEntry[];
}

/** The current trust-zone REQ body a landing block would overwrite — resolved the
 *  same way `archive.service`'s in-place merge resolves it (`indexSpec` boundaries,
 *  the title line stripped), across the main file and any slice, so the check and
 *  archive compare against byte-identical text. */
function resolveExistingReqBody(
  featuresDir: string,
  feature: string,
  reqId: string,
): string | null {
  if (!isSafeResourceName(feature)) return null;
  const loaded = loadFeatureSpecContent(featuresDir, feature);
  if (!loaded) return null;
  const specContent: SpecContent = loaded.specContent;
  const rec = indexSpec(specContent).requirements.find(
    (r) => r.id === reqId,
  );
  if (!rec) return null;
  const source = rec.slice
    ? typeof specContent === 'string'
      ? undefined
      : specContent.slices[rec.slice]
    : typeof specContent === 'string'
      ? specContent
      : specContent.main;
  if (source === undefined) return null;
  const oldLines = stripTrailingCr(source.slice(rec.start, rec.end)).split('\n');
  return oldLines.slice(1).join('\n');
}

/**
 * Collect landing-fidelity facts for every change in `.prospec/changes/`.
 *
 * Deliberately NOT audit-scoped like the provenance gates: the whole point is to
 * surface an undeclared landing-block drop OR a mis-pointing routing header at
 * plan/review/verify — before archive, the only station that catches them today —
 * so every in-progress change's delta-spec is read regardless of status. Only a
 * missing `.prospec/changes/` makes the source unavailable; a change with no
 * delta-spec, no MODIFIED/REMOVED entry, or no `**Feature:**` simply contributes no
 * entries. Per-change I/O is guarded so one unreadable file costs its own entry,
 * never the other eighteen verdicts. The reqId→home index is built once per run and
 * shared across every entry's routing resolution.
 */
export function collectDeltaSpecLandingFidelity(
  featuresDir: string,
  cwd: string,
  archive?: ArchiveInputSet,
): DeltaSpecLandingFidelitySource {
  const changesDir = path.resolve(cwd, '.prospec/changes');
  if (!existsSync(changesDir)) {
    return {
      available: false,
      reason: 'source unavailable: .prospec/changes/ not found (not version-controlled)',
      changes: [],
      entries: [],
    };
  }
  const reqHomes = buildReqHomeIndex(featuresDir);
  const entries: LandingFidelityEntry[] = [];
  const changes: string[] = [];
  for (const change of enumerateChangeMetadata(changesDir, cwd, archive)) {
    // The delta-spec read goes through the non-throwing wrapper (null = absent or
    // unreadable), so one bad file skips its change rather than aborting all 19 checks.
    const deltaContent = archive
      ? acceptedInputs(archive, change.name)?.['delta-spec.md']?.toString('utf8') ?? null
      : readTextOrSkip(path.join(changesDir, change.name, 'delta-spec.md'));
    if (deltaContent === null) continue;
    changes.push(change.name);
    const sourcePath = change.source_path.replace(/metadata\.yaml$/, 'delta-spec.md');
    for (const entry of iterateDeltaEntries(deltaContent)) {
      // REMOVED joins MODIFIED here: both carry a `**Feature:**` the archive write
      // path routes by, so a mis-pointing one must fail the same way (issue #211).
      // A REMOVED entry has no landing block, so only its routing header is assessed.
      if ((entry.section !== 'MODIFIED' && entry.section !== 'REMOVED') || !entry.feature) continue;
      const landing = extractDeltaBlock(entry.body, 'Spec').content;
      const droppedContent = extractDeltaBlock(entry.body, 'Dropped').content;
      entries.push({
        change: change.name,
        source_path: sourcePath,
        reqId: entry.reqId,
        feature: entry.feature,
        resolution: classifyRoutingResolution(entry.reqId, entry.feature, reqHomes),
        landing,
        existingBody:
          landing === '' ? null : resolveExistingReqBody(featuresDir, entry.feature, entry.reqId),
        declared: declaredDrops(entry.body),
        droppedBlockPresent: droppedContent.trim() !== '',
        emptySpec: emptyLandingBlock(entry),
      });
    }
  }
  return { available: true, changes, entries };
}

/**
 * Collect test-provenance facts for every change in `.prospec/changes/`
 * (REQ-LIB-033). Reads the effective test-input identity and the baseline
 * `--record-tests` wrote, per target in change mode. Unavailable (not a git
 * repo or no `.prospec/changes/`) → the check
 * skips, never a fabricated pass. An unresolvable test command is NOT source
 * unavailability — it lands in `command_unavailable_reason` while the changes are
 * still enumerated, so recorded failures survive it (issue #103).
 */
export function collectTestProvenance(
  cwd: string,
  testCommand: string | null,
  digest: string | null,
  /** Injection seam for the platform probe. Omitting it yields the real platform,
   *  so production behaviour cannot be changed by forgetting it — it exists so the
   *  win32 shim branch is provable from a POSIX host. The default carries this
   *  collector's `cwd`, which is the cwd `--record-tests` would spawn the suite in —
   *  the same directory libuv resolves a bare argv[0] against. */
  probe: ExecutableProbe = defaultExecutableProbe(process.env, process.platform, cwd),
  /** The one whole-tree clean signal — placed after `probe` so existing positional
   *  probe callers keep working. Defaults to computing it; check.service passes the
   *  once-computed value shared with collectReviewProvenance. */
  workingTreeClean: boolean | null = computeWorkingTreeClean(cwd),
  /** The one work-tree probe — placed after `workingTreeClean` so existing positional
   *  callers keep working. Defaults to probing; check.service shares its once-computed
   *  value across the git-backed collectors. */
  inWorkTree: boolean = isGitWorkTree(cwd),
  testState?: TestInputState,
  forChange?: EvidenceStates['forChange'],
  archive?: ArchiveInputSet,
): TestProvenanceSource {
  const unavailable = (reason: string): TestProvenanceSource => ({
    available: false,
    reason,
    command_unavailable_reason: null,
    current_digest: null,
    working_tree_clean: null,
    changes: [],
  });
  if (!inWorkTree) return unavailable('source unavailable: not a git repository');
  const changesDir = path.resolve(cwd, '.prospec/changes');
  if (!existsSync(changesDir)) {
    return unavailable(
      'source unavailable: .prospec/changes/ not found (not version-controlled)',
    );
  }
  const current_digest = digest;
  // An unset or unspawnable command is a fact about THIS machine, not about the
  // recorded runs — it must never gate enumeration. The old early-return here
  // (available: false, changes: []) suppressed recorded non-zero exits, letting a
  // known-red change reach `verified` wherever the command stopped resolving
  // (issue #103). The evaluator judges recorded failures before this reason.
  let command_unavailable_reason: string | null = null;
  if (testCommand === null) {
    command_unavailable_reason =
      'test command unavailable: no test command configured — set tech_stack.test_command in .prospec.yaml';
  } else {
    const unspawnable = unspawnableReason(testCommand, probe);
    if (unspawnable !== null) {
      command_unavailable_reason = `test command unavailable: ${unspawnable}`;
    }
  }
  const changes: TestProvenanceChange[] = [];
  for (const entry of enumerateChangeMetadata(changesDir, cwd, archive)) {
    if (entry.meta === null) continue; // unparseable — metadata-completeness owns that finding
    const record = readTestEvidenceRecord(entry.meta);
    const attempt = record.latestAttempt;
    changes.push({
      name: entry.name,
      source_path: entry.source_path,
      status: readString(entry.meta.status),
      scale: readString(entry.meta.scale),
      ...(forChange && { scoped: forChange(entry.name, entry.meta.related_modules).test }),
      version_supported: record.versionSupported,
      recorded_identity: record.recordedIdentity,
      recorded_date: record.recordedDate,
      ...(record.recordedTier !== undefined ? { recorded_tier: record.recordedTier } : {}),
      ...(attempt?.tier !== undefined ? { attempt_tier: attempt.tier } : {}),
      attempt_identity: attempt?.identity,
      attempt_date: attempt?.date,
      attempt_id: attempt?.id,
      attempt_outcome: attempt?.outcome ?? '',
      attempt_command: attempt?.command ?? '',
      attempt_reason: attempt?.reason ?? '',
      attempt_signal: attempt?.signal ?? '',
      attempt_exit_code: attempt?.exitCode,
      attempt_before_digest: attempt?.beforeDigest,
      attempt_after_digest: attempt?.afterDigest,
      recorded_digest: record.recordedDigest,
      recorded_attempt_id: record.recordedAttemptId,
      recorded_exit_code: record.recordedExitCode,
      recorded_command: record.recordedCommand,
      backfill_draft_present: existsSync(
        path.join(changesDir, entry.name, 'backfill-draft.md'),
      ),
    });
  }
  return {
    available: true,
    command_unavailable_reason,
    current_digest,
    current_identity: testState?.identity,
    ...(testState?.fullRunReuse ? { full_run_reuse: true as const } : {}),
    current_command: testCommand === null ? null : tokenizeCommand(testCommand).join(' '),
    snapshot_reason: testState?.reason,
    working_tree_clean: workingTreeClean,
    changes,
  };
}

/** The test-evidence half of one change's metadata, read the same way by the
 *  drift collector and the target gate collector (one mapping, not two). */
export type TestEvidenceRecord = Pick<
  TestEvidenceFacts,
  'recordedDigest' | 'recordedExitCode' | 'recordedCommand' | 'recordedAttemptId' | 'recordedIdentity' | 'recordedDate' | 'versionSupported' | 'recordedTier' | 'latestAttempt'
>;

/** The single absent-means-full mapping of a recorded `tier` (REQ-TYPES-120):
 *  undefined for full, `scoped`, or `unrecognized` for any other written value. */
export function readRecordedTier(value: Record<string, unknown> | undefined): Exclude<RecordedTestTier, 'full'> | undefined {
  if (value === undefined || value.tier === undefined) return undefined;
  return value.tier === 'scoped' ? 'scoped' : 'unrecognized';
}

/** The tier a gate selects its command by: the latest attempt's, or with no
 *  attempt the durable record's (REQ-LIB-118). */
export function selectionTier(record: Pick<TestEvidenceRecord, 'latestAttempt' | 'recordedTier'>): Exclude<RecordedTestTier, 'full'> | undefined {
  return record.latestAttempt ? record.latestAttempt.tier : record.recordedTier;
}

export function readTestEvidenceRecord(meta: Record<string, unknown>): TestEvidenceRecord {
  const prov = asRecord(meta.test_provenance) ?? undefined;
  const attempt = asRecord(meta.test_attempt) ?? undefined;
  const recordedTier = readRecordedTier(prov);
  const attemptTier = readRecordedTier(attempt);
  const hasIdentity = attempt && (attempt.fingerprint_version !== undefined || attempt.scope !== undefined ||
    attempt.test_policy !== undefined || attempt.scope_digest !== undefined);
  return {
    recordedIdentity: prov && readEvidenceIdentity(prov),
    recordedDate: prov && typeof prov.date === 'string' ? prov.date : undefined,
    recordedDigest: prov && typeof prov.digest === 'string' ? prov.digest : null,
    recordedExitCode: prov && typeof prov.exit_code === 'number' ? prov.exit_code : null,
    recordedCommand: prov ? readString(prov.command) : '',
    recordedAttemptId: prov && typeof prov.attempt_id === 'string' ? prov.attempt_id : undefined,
    versionSupported: (prov?.fingerprint_version === FINGERPRINT_VERSION && prov?.scope === EVIDENCE_SCOPE)
      || (prov?.fingerprint_version === TEST_FINGERPRINT_VERSION && prov?.scope === TEST_EVIDENCE_SCOPE)
      || (prov?.fingerprint_version === CHANGE_TEST_FINGERPRINT_VERSION && prov?.scope === CHANGE_EVIDENCE_SCOPE),
    ...(recordedTier !== undefined ? { recordedTier } : {}),
    latestAttempt: attempt
      ? {
          ...(attemptTier !== undefined ? { tier: attemptTier } : {}),
          ...(hasIdentity ? { identity: readEvidenceIdentity(attempt) } : {}),
          date: typeof attempt.date === 'string' ? attempt.date : undefined,
          id: readString(attempt.id),
          outcome: readString(attempt.outcome),
          command: typeof attempt.command === 'string' ? attempt.command : undefined,
          exitCode: typeof attempt.exit_code === 'number' ? attempt.exit_code : undefined,
          signal: typeof attempt.signal === 'string' ? attempt.signal : undefined,
          reason: typeof attempt.reason === 'string' ? attempt.reason : undefined,
          beforeDigest: typeof attempt.before_digest === 'string' ? attempt.before_digest : undefined,
          afterDigest: typeof attempt.after_digest === 'string' ? attempt.after_digest : undefined,
        }
      : undefined,
  };
}

export interface ChangeTestEvidenceObservation {
  scopedReview?: TestInputState;
  facts: TestEvidenceFacts;
  /** The metadata.yaml bytes the facts were read from — the fence a gate compares
   *  before it writes, so a verdict never lands on a record that moved. */
  metadataBytes: Buffer;
}

/**
 * Collect the test-evidence facts of ONE change for the lifecycle gates
 * (REQ-LIB-080). Target-scoped: a sibling's missing or red record is not read.
 * Unlike `collectTestProvenance` this is not a drift source — it reads the
 * target through the validating metadata owner and THROWS when the record is
 * unreadable, so an I/O or schema failure is a refusal upstream and never turns
 * into a no-command fact. Works outside Git: the snapshot is then honestly
 * unprovable (`currentDigest: null` with its reason) while the metadata and
 * command-policy facts are still real.
 */
export function collectChangeTestEvidence(
  cwd: string,
  changeName: string,
  testCommand: string | null,
  inputs: ChangeState | TestInputState | EvidenceStates,
  probe: ExecutableProbe = defaultExecutableProbe(process.env, process.platform, cwd),
): ChangeTestEvidenceObservation {
  const changeDir = path.join(cwd, '.prospec', 'changes', changeName);
  const metadataPath = path.join(changeDir, 'metadata.yaml');
  // A gate reader refuses LOUDLY on an unreadable record — but as a classified
  // error carrying remediation: a raw ENOENT reaches the CLI as the unclassified
  // "An unexpected error occurred", with nothing for the caller to act on.
  // (`readChangeMetadata` already raises YamlParseError / MetadataValidationError
  // for a record that exists but does not parse or validate.)
  let metadataBytes: Buffer;
  try {
    metadataBytes = readFileSync(metadataPath);
  } catch (error) {
    throw new PrerequisiteError(
      `metadata.yaml for change "${changeName}" cannot be read (${error instanceof Error ? error.message : String(error)})`,
      `Restore .prospec/changes/${changeName}/metadata.yaml — the test gate adjudicates that record and never substitutes an exemption for an unreadable one`,
    );
  }
  const { metadata } = readChangeMetadata(metadataPath, changeName);
  const scoped = 'test' in inputs ? inputs.forChange?.(changeName, metadata.related_modules) : undefined;
  const snapshot: InputSnapshot & { identity?: TestEvidenceIdentity } =
    'test' in inputs ? scoped?.test ?? inputs.test : inputs;
  let commandUnavailableReason: string | null = null;
  if (testCommand === null) {
    commandUnavailableReason =
      'test command unavailable: no test command configured — set tech_stack.test_command in .prospec.yaml';
  } else {
    const unspawnable = unspawnableReason(testCommand, probe);
    if (unspawnable !== null) commandUnavailableReason = `test command unavailable: ${unspawnable}`;
  }
  return {
    metadataBytes,
    ...(scoped && { scopedReview: scoped.review }),
    facts: {
      changeName,
      scale: metadata.scale ?? 'standard',
      backfillDraftPresent: existsSync(path.join(changeDir, 'backfill-draft.md')),
      commandUnavailableReason,
      currentDigest: snapshot.digest,
      ...(snapshot.identity ? { currentIdentity: snapshot.identity } : {}),
      currentCommand: testCommand === null ? null : tokenizeCommand(testCommand).join(' '),
      ...(snapshot.reason ? { snapshotReason: snapshot.reason } : {}),
      ...('fullRunReuse' in snapshot && snapshot.fullRunReuse ? { fullRunReuse: true as const } : {}),
      ...readTestEvidenceRecord(metadata as unknown as Record<string, unknown>),
    },
  };
}

/**
 * Collect the Constitution's rule inventory (REQ-LIB-032). The parse itself is the
 * pure `parseConstitutionRules`; this is only the read. Two distinct honest
 * unavailable reasons — the file is missing, or it declares no principles — because
 * an empty inventory is no facts, and no facts must never present as a pass.
 */
export function collectConstitutionRules(
  constitutionPath: string,
  cwd: string,
): ConstitutionRuleSource {
  const source_path = path.relative(cwd, constitutionPath).replace(/\\/g, '/');
  // Read through the canonical contained reader: a `paths.base_dir` escaping the
  // repo must not turn the report into an out-of-tree file oracle, and an
  // unreadable path (EISDIR/EACCES/oversized) must degrade to an honest skip
  // rather than throw out of runChecks and kill every other check.
  const content = readContainedFile(cwd, source_path);
  if (content === null) {
    return {
      available: false,
      reason: `source unavailable: ${source_path} not found or not readable inside the repo`,
      source_path,
      rules: [],
    };
  }
  const rules = parseConstitutionRules(content);
  if (rules.length === 0) {
    return {
      available: false,
      reason: `source unavailable: ${source_path} declares no principles`,
      source_path,
      rules: [],
    };
  }
  return { available: true, source_path, rules };
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Exported for the record paths in check.service, which must tell "not a git
 *  repository" apart from "in a repo, but the digest could not be computed"
 *  (issue #103: both used to report the former). */
export function isGitWorkTree(cwd: string): boolean {
  try {
    execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Enumerate one change ledger directory, yielding every entry that HAS a
 * metadata.yaml. `meta` is null when the file is unparseable or not a mapping, so
 * each caller keeps its own policy for a corrupt record (review-provenance skips
 * it; metadata-completeness reports it fully incomplete) instead of four
 * hand-copied enumerations drifting apart (PB-006).
 */
function enumerateChangeMetadata(
  dir: string,
  cwd: string,
  archive?: ArchiveInputSet,
): Array<{
  name: string;
  source_path: string;
  meta: Record<string, unknown> | null;
}> {
  const out: Array<{ name: string; source_path: string; meta: Record<string, unknown> | null }> = [];
  for (const name of (archive ? [...archive.keys()] : readdirSync(dir)).sort()) {
    const metadataPath = path.join(dir, name, 'metadata.yaml');
    const metadata = archive && acceptedInputs(archive, name)?.['metadata.yaml'];
    if (archive ? !metadata : !existsSync(metadataPath)) continue;
    const source_path = path.relative(cwd, metadataPath).replace(/\\/g, '/');
    let meta: Record<string, unknown> | null = null;
    try {
      const parsed = parseYaml<unknown>(metadata?.toString('utf8') ?? readFileSync(metadataPath, 'utf-8'), metadataPath);
      // parseYaml returns null (never throws) for empty/blank/comment-only/`null`
      // content — any non-mapping result is reported as null, same as a parse error.
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        meta = parsed as Record<string, unknown>;
      }
    } catch {
      // unparseable metadata — reported as null for the caller to decide
    }
    out.push({ name, source_path, meta });
  }
  return out;
}

/**
 * Collect metadata-completeness facts for every change in `.prospec/changes/`.
 * Each change reports which REQUIRED_METADATA_FIELDS are absent/empty and, for a
 * verified/archived change, whether quality_log records a prospec-verify S/A
 * grade. Mirrors collectTaskStates' change enumeration; needs no git. Unparseable
 * metadata is reported as fully incomplete (a corrupt file must not slip through),
 * never skipped. Unavailable (no `.prospec/changes/`) → the check skips.
 */
export function collectMetadataCompleteness(cwd: string, archive?: ArchiveInputSet): MetadataCompletenessSource {
  const changesDir = path.resolve(cwd, '.prospec/changes');
  if (!existsSync(changesDir)) {
    return {
      available: false,
      reason: 'source unavailable: .prospec/changes/ not found (not version-controlled)',
      changes: [],
    };
  }
  const changes: MetadataCompletenessChange[] = [];
  for (const { name, source_path, meta } of enumerateChangeMetadata(changesDir, cwd, archive)) {
    // unparseable or non-mapping metadata is the worst incompleteness, not a skip —
    // a corrupt file must not slip through.
    if (meta === null) {
      changes.push({
        name,
        source_path,
        status: '',
        missing_fields: [...REQUIRED_METADATA_FIELDS],
        missing_verify_grade: false,
      });
      continue;
    }
    const missing_fields = REQUIRED_METADATA_FIELDS.filter((f) => {
      const v = meta[f];
      return typeof v !== 'string' ? true : v.trim().length === 0;
    });
    const status = readString(meta.status);
    changes.push({
      name,
      source_path,
      status,
      missing_fields,
      missing_verify_grade: GRADED_STATUSES.has(status) && !hasVerifyGrade(meta.quality_log, status),
    });
  }
  return { available: true, changes };
}

/** True when the prospec-verify grade that still counts is S or A.
 *  Prefers the structured `grade` field (issue #61); falls back to the legacy
 *  shape where the grade was written into `result` (pre-#61 metadata) so already
 *  archived changes still satisfy the gate. Which entry counts depends on
 *  `status`: `archived` keeps the historical any-entry reading so stable history
 *  cannot flip, while every other graded status reads only the LATEST verify —
 *  a re-verify at B/C/D must not stay green on an earlier S/A. */
function hasVerifyGrade(quality_log: unknown, status: string): boolean {
  if (!Array.isArray(quality_log)) return false;

  // Trimmed like every quality_log consumer: these rows come off raw YAML with no schema
  // pass, and an exact match on `"A "` would flip a genuinely verified change
  // into a FAIL-class metadata-completeness finding (#103, PB-007 sweep).
  const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  type LogEntry = { skill?: unknown; result?: unknown; grade?: unknown };
  const asEntry = (entry: unknown): LogEntry | null =>
    entry !== null && typeof entry === 'object' ? (entry as LogEntry) : null;
  const isVerify = (entry: unknown): boolean => str(asEntry(entry)?.skill) === 'prospec-verify';
  const isPass = (entry: unknown): boolean => {
    const e = asEntry(entry);
    if (e === null) return false;
    const grade = str(e.grade);
    const result = str(e.result);
    return grade === 'S' || grade === 'A' || result === 'S' || result === 'A';
  };

  if (status === 'archived') {
    return quality_log.some((entry) => isVerify(entry) && isPass(entry));
  } else {
    const lastVerify = quality_log.findLast(isVerify);
    return lastVerify ? isPass(lastVerify) : false;
  }
}

// --- Artifact language (REQ-LIB-037) ---

/**
 * Unicode ranges that identify an artifact language's writing system.
 *
 * Deliberately a small allowlist rather than a language detector: presence of a
 * script is a fact a regex can settle, whereas "is this prose Spanish?" is not.
 * A language absent from this table makes the check SKIP with that reason — the
 * honest outcome, since a vacuous pass would report "language verified" for
 * every Latin-script project while inspecting nothing.
 */
const SCRIPT_PATTERNS: ReadonlyArray<{ match: RegExp; script: RegExp }> = [
  { match: /chinese|中文|japanese|日本語|korean|한국어/i, script: /[぀-ヿ㐀-䶿一-鿿가-힯]/ },
  // Digraphic languages (Serbian, Kazakh, Uzbek…) stay OUT of the alternation:
  // their name cannot decide the script. `LATIN_ORTHOGRAPHY` above handles the
  // explicitly-Latin spellings of every entry here; a project writing one of
  // these in Cyrillic opts in by naming the script.
  { match: /russian|русский|ukrainian|українська|bulgarian|български|cyrillic/i, script: /[Ѐ-ӿ]/ },
  { match: /arabic|العربية|persian|فارسی|farsi|urdu|اردو/i, script: /[؀-ۿ]/ },
  { match: /hebrew|עברית/i, script: /[֐-׿]/ },
  { match: /thai|ไทย/i, script: /[฀-๿]/ },
  { match: /hindi|हिन्दी|marathi|nepali|sanskrit|devanagari/i, script: /[ऀ-ॿ]/ },
  { match: /greek|ελληνικά/i, script: /[Ͱ-Ͽἀ-῿]/ },
];

/**
 * A name that declares a Latin/romanised orthography for a language whose base
 * name would otherwise resolve to a non-Latin script.
 *
 * Rule, not a list of exceptions: `Serbian (Latin)`, `Hindi (Romanized)`,
 * `Persian (Latin)` and `Urdu (Roman)` all name a language written in Latin
 * letters, and guessing the base script would flag 100% of such a project's
 * artifacts — the mass false positive this check exists to avoid. `Greeklish`
 * (Latin transliteration of Greek) is the same shape without parentheses.
 */
const LATIN_ORTHOGRAPHY =
  /\b(latin|roman|romanized|romanised|romaji|transliterat\w*|pinyin)\b|greeklish|ローマ字|拼音|латиница|latinica/i;

/** The script test for an artifact language, or undefined when undetectable. */
export function scriptPatternFor(language: string): RegExp | undefined {
  if (LATIN_ORTHOGRAPHY.test(language)) return undefined;
  return SCRIPT_PATTERNS.find((entry) => entry.match.test(language))?.script;
}

/** Why `scriptPatternFor` returned nothing — the two causes are not the same gap. */
export function scriptGapReason(language: string): string {
  return LATIN_ORTHOGRAPHY.test(language)
    ? `artifact language "${language}" declares a Latin orthography, which overrides ` +
      'its base-language script — presence cannot be settled by character range'
    : `artifact language "${language}" is not in the script table — its writing ` +
      'system may well be settleable by character range; what is missing is a ' +
      'mapping from this NAME to a script, so nothing is claimed';
}

export interface ArtifactLanguageFile {
  /** repo-relative, posix-separated (finding anchor). */
  path: string;
  hasScript: boolean;
}

export interface ArtifactLanguageSource {
  available: boolean;
  reason?: string;
  language: string;
  files: ArtifactLanguageFile[];
}

/**
 * Collect the artifact-language sample.
 *
 * The scan set is derived from the resolved language scope's `nativePaths` — the
 * same resolver the Constitution's Language Policy rule is generated from — and
 * is a deliberate SUBSET of it, so it enforces less than the rule states but can
 * never contradict it.
 * Archive and abandoned history are excluded: preserved attempts are historical
 * records; flagging their copied content would be unactionable noise.
 *
 * The sample is NARROWER than "every `.md` under nativePaths", and the honest
 * framing is definitional, not a list: whatever the canonical scanner filters is
 * simply not in the sample, and this collector cannot tell those files from files
 * that were never there. Reusing the scanner is the right trade — a compliance
 * check should not be the one reader that opens a credential-shaped file — but it
 * inherits every one of its filters: hardcoded security patterns (`*secret*`,
 * `*credential*`, `*.env*`, `*.key`, `*.pem` — prospec's own defaults, NOT the
 * project's `.prospec.yaml` `exclude:` list, which is deliberately not consulted),
 * symlinked entries
 * (`followSymbolicLinks: false`), dotfiles, and depth over 10.
 *
 * What this collector DOES guarantee is narrower and exact: the four classes
 * recorded in `unread[]` below never report as clean. Everything else the scanner
 * removes is indistinguishable from absence — stated here rather than papered
 * over, because four rounds of this defect each came from claiming more.
 *
 * Every finding is WARN-class. A fail tier for the committed record is the right
 * end state, but it needs a shrink-only legacy exemption first: this repo alone
 * carries 9 pre-existing English archive summaries, and any project adopting
 * prospec mid-life has its own — a gate that reds them on day one gets switched
 * off rather than satisfied.
 */
export function collectArtifactLanguage(
  cwd: string,
  scope: { language: string; nativePaths: string[] },
  archive?: ArchiveInputSet,
): ArtifactLanguageSource {
  const script = scriptPatternFor(scope.language);
  if (!script) {
    return {
      available: false,
      reason: scriptGapReason(scope.language),
      language: scope.language,
      files: [],
    };
  }

  const files: ArtifactLanguageFile[] = [];
  // The four classes below degrade the whole source rather than reporting clean:
  // a lexically escaping root, a root resolving outside via symlink, a scanner
  // throw, and a file that could not be read. This is the exact guarantee — not
  // "anything unread", which four rounds of this defect proved unattainable
  // while the scanner keeps filters this collector cannot enumerate.
  const unread: string[] = [];
  for (const glob of scope.nativePaths) {
    // Keyed on the exported constant, never a twin literal: relocating the
    // archive glob must not silently pull 300+ gitignored copies into scope.
    if (glob === ARCHIVE_NATIVE_GLOB || glob === ABANDONED_NATIVE_GLOB) continue;
    const absRoot = path.resolve(cwd, glob.replace(/\/\*\*$/, ''));
    // A scope that escapes the repo is refused — but refusing is not the same
    // as finding it clean, so it is recorded rather than skipped over.
    if (path.relative(cwd, absRoot).startsWith('..')) {
      unread.push(`${glob} (outside the repository)`);
      continue;
    }
    // A root that simply does not exist is nothing to scan — a legitimate
    // absence, not an unread file. (Limitation, stated rather than papered
    // over: an existing root whose PARENT is unreadable is indistinguishable
    // from an absent one here, because existsSync reports false for both.)
    if (!existsSync(absRoot)) continue;
    if (!existsContained(absRoot, cwd)) {
      unread.push(`${glob} (resolves outside the repository)`);
      continue;
    }
    // The canonical scanner ignores symlinks and bounds depth, but it does NOT
    // swallow scan errors — it re-raises EACCES/ENOTDIR as ScanError. Catching
    // is what stops one unreadable directory from taking the other thirteen
    // verdicts down with it; recording is what stops it reporting as clean.
    let found: string[];
    try {
      ({ files: found } = scanDirSync('**/*.md', { cwd: absRoot }));
    } catch (err) {
      unread.push(`${glob} (${err instanceof Error ? err.message : String(err)})`);
      continue;
    }
    for (const rel of found) {
      const relPath = path
        .join(path.relative(cwd, absRoot), rel)
        .replace(/\\/g, '/');
      const bytes = archive && archiveFileAt(archive, relPath);
      if (bytes === null) continue;
      const body = bytes === undefined ? readContainedFile(cwd, relPath) : bytes.toString('utf8');
      if (body === null) {
        unread.push(relPath);
        continue;
      }
      // The predicate is the file's PROSE, not its raw bytes: fenced blocks are
      // stripped first, like every sibling markdown collector, so an English
      // artifact quoting one native string in a code sample does not score as
      // written in that language.
      const prose = withoutFencedBlocks(body.split('\n')).join('\n');
      files.push({ path: relPath, hasScript: script.test(prose) });
    }
  }
  if (unread.length > 0) {
    return {
      available: false,
      reason:
        `could not read ${unread.length} path(s) in scope (${unread.slice(0, 3).join('; ')}` +
        `${unread.length > 3 ? ', …' : ''}) — reporting unchecked rather than clean`,
      language: scope.language,
      files: [],
    };
  }
  // Codepoint order, NOT localeCompare — ICU collation varies per environment
  // and would break cross-machine report byte-identity.
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { available: true, language: scope.language, files };
}

export interface LanguagePolicyDriftSource {
  available: boolean;
  reason?: string;
  /** repo-relative, posix-separated Constitution path (finding anchor). */
  source_path: string;
  /** Resolved zone languages, so the finding can name what the rule was rendered for. */
  artifact_language: string;
  trust_zone_language: string;
  /** null when the file could not be read at all. */
  verdict: LanguagePolicyComparison | null;
}

/**
 * Collect the Language Policy drift verdict (REQ-LIB-074): the Constitution's
 * Language Policy `**Description**:` against the Description `languagePolicyRule`
 * renders for the project's resolved scope. The judgment is the pure
 * `compareLanguagePolicy` — the same one `prospec upgrade`'s stale signal reads —
 * so the two surfaces cannot disagree; this is only the read and the mapping of
 * "nothing to compare" onto an honest skip.
 *
 * Three unavailable reasons, never a vacuous pass: the file is unreadable inside
 * the repo, it declares no Language Policy principle, or that principle carries no
 * `**Description**:` field (a free-text rule the owner wrote is not judged).
 * Nothing here may throw: this is an argument to `runChecks(...)`, so one
 * exception would take every other verdict down with it.
 */
export function collectLanguagePolicyDrift(
  constitutionPath: string,
  cwd: string,
  scope: LanguageScope,
  expectedDescription: string,
): LanguagePolicyDriftSource {
  const source_path = path.relative(cwd, constitutionPath).replace(/\\/g, '/');
  const base = {
    source_path,
    artifact_language: scope.language,
    trust_zone_language: scope.trustZoneLanguage,
  };
  try {
    const content = readContainedFile(cwd, source_path);
    if (content === null) {
      return {
        ...base,
        available: false,
        reason: `source unavailable: ${source_path} not found or not readable inside the repo`,
        verdict: null,
      };
    }
    const verdict = compareLanguagePolicy(content, expectedDescription, scope);
    if (verdict === 'missing-section') {
      return {
        ...base,
        available: false,
        reason: `source unavailable: ${source_path} declares no Language Policy principle`,
        verdict,
      };
    }
    if (verdict === 'no-description') {
      return {
        ...base,
        available: false,
        reason: `source unavailable: the Language Policy principle in ${source_path} carries no **Description**: field (free-text rule, not compared)`,
        verdict,
      };
    }
    return { ...base, available: true, verdict };
  } catch (err) {
    return {
      ...base,
      available: false,
      reason: `source unavailable: ${err instanceof Error ? err.message : String(err)}`,
      verdict: null,
    };
  }
}

/**
 * Collect Canonical Doc Drift - compares each present canonical/no-authored-content
 * init doc against its template-rendered content. Resolves actual locations, reuses
 * init's rendering path, and normalizes CRLF to LF for comparison.
 */
export function collectCanonicalDocDrift(
  config: ProspecConfig,
  cwd: string,
  initDocs: InitDocRenderer,
): CanonicalDocDriftSource {
  const docs: CanonicalDocDriftItem[] = [];
  let contexts;
  try {
    contexts = initDocs.buildInitDocContexts(config, cwd);
  } catch (e) {
    // Never throw out of a runChecks(...) argument (AC#3): a malformed config that
    // still passed readConfig must degrade this one check to skipped, not abort all.
    return {
      available: false,
      reason: `source unavailable: ${e instanceof Error ? e.message : String(e)}`,
      docs: [],
    };
  }

  for (const doc of CANONICAL_INIT_DOCS) {
    const { absPath, label } = initDocs.resolveInitDocLocation(doc, config, cwd);
    if (!existsSync(absPath)) continue;

    const actual = readTextOrSkip(absPath);
    if (actual === null) continue;
    let expected: string;
    try {
      expected = initDocs.renderInitDoc(doc, contexts);
    } catch {
      // The spec explicitly requires: "the collector never throws (per-doc read/render is try/skip)"
      continue;
    }

    // For a doc whose user block is project-owned (the extension registry),
    // neutralize user-block differences before comparing. mergeContent keeps
    // arg1's auto block and arg2's user block, so (actual, expected) yields
    // actual's auto block under expected's user block: auto-block drift is still
    // detected, project edits to the user block are exempt. (Arg order is
    // deliberately the reverse of mergeContent's usual freshTemplate/onDisk sense.)
    const comparableActual = doc.preserveUserContent
      ? mergeContent(actual, expected)
      : actual;
    const normActual = comparableActual.replace(/\r\n/g, '\n').trimEnd() + '\n';
    const normExpected = expected.replace(/\r\n/g, '\n').trimEnd() + '\n';

    docs.push({
      source_path: label,
      matches: normActual === normExpected,
    });
  }

  if (docs.length === 0) {
    return { available: false, reason: 'no canonical docs present', docs: [] };
  }

  return { available: true, docs };
}

/** One shipped skill's deployment under one configured root. */
export interface SkillReferenceDeployment {
  /** Deployment root as configured, e.g. `.claude/skills`. */
  skill_path: string;
  /** Shipped skill name. */
  skill: string;
  /** Repo-relative path of the deployed SKILL.md. */
  source_path: string;
  /** The deployed instructions, or null when they could not be read. */
  text: string | null;
  /** Deployed file names under `references/`, sorted; empty when there is none. */
  references: string[];
}

export interface SkillReferenceMapSource {
  available: boolean;
  reason?: string;
  deployments: SkillReferenceDeployment[];
  /** Assessed roots, including absent roots represented by missing deployments. */
  roots: string[];
  /** Roots that exist but could not be read, with the reason, so the evaluator can
   *  report them as skipped instead of reading their absence as agreement. */
  unreadableRoots: Record<string, string>;
}

/**
 * Read every configured host's shipped-skill deployment: the SKILL.md bytes and
 * the `references/` inventory, per skill, per root.
 *
 * Roots are deduplicated by path, not by agent: three of the four supported hosts
 * share `.agents/skills`, and counting that directory three times would report the
 * same divergence three times. Only skills the registry ships are read — a project's
 * own skill directory is outside this check and must not surface as an orphan.
 *
 * An absent configured root contributes missing deployments. A root that cannot
 * be enumerated for another reason is recorded in `unreadableRoots`, so a healthy
 * host cannot silently certify a second host that was never assessed.
 */
export function collectSkillReferenceMap(
  config: ProspecConfig,
  cwd: string,
): SkillReferenceMapSource {
  const agents = config.agents ?? [];
  if (agents.length === 0) {
    return {
      available: false,
      reason: 'source unavailable: no configured agent',
      deployments: [],
      roots: [],
      unreadableRoots: {},
    };
  }
  const skillPaths = [
    ...new Set(
      agents
        .map((agent) => AGENT_CONFIGS[agent as keyof typeof AGENT_CONFIGS]?.skillPath)
        .filter((skillPath): skillPath is string => typeof skillPath === 'string'),
    ),
  ].sort();

  const deployments: SkillReferenceDeployment[] = [];
  const roots: string[] = [];
  const unreadableRoots: Record<string, string> = {};
  for (const skillPath of skillPaths) {
    const absolute = path.resolve(cwd, skillPath);
    try {
      readdirSync(absolute, { withFileTypes: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        unreadableRoots[skillPath] = e instanceof Error ? e.message : String(e);
        continue;
      }
    }
    roots.push(skillPath);
    for (const skill of SKILL_DEFINITIONS) {
      const skillRel = `${skillPath}/${skill.name}/SKILL.md`;
      deployments.push({
        skill_path: skillPath,
        skill: skill.name,
        source_path: skillRel,
        text: readContainedFile(cwd, skillRel),
        references: deployedReferenceNames(cwd, `${skillPath}/${skill.name}/references`),
      });
    }
  }

  if (roots.length === 0) {
    const reason =
      Object.keys(unreadableRoots).length > 0
        ? `source unavailable: ${Object.entries(unreadableRoots).map(([root, why]) => `${root} (${why})`).join('; ')}`
        : 'source unavailable: no configured agent has a deployed skills directory';
    return { available: false, reason, deployments: [], roots: [], unreadableRoots };
  }
  return { available: true, deployments, roots, unreadableRoots };
}

/** Deployed reference file names under one skill, sorted; empty when unreadable. */
function deployedReferenceNames(cwd: string, relDir: string): string[] {
  try {
    return readdirSync(path.resolve(cwd, relDir), { withFileTypes: true })
      .filter((entry) => !entry.isDirectory() && entry.name.endsWith('.md') && isSafeResourceName(entry.name))
      .filter((entry) => {
        const rel = path.join(relDir, entry.name);
        try {
          // A name alone cannot prove deployment: reject broken links, special
          // files, escaped targets and unreadable bytes through the shared reader.
          return statSync(path.resolve(cwd, rel)).isFile() && readContainedFile(cwd, rel) !== null;
        } catch {
          return false;
        }
      })
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}
