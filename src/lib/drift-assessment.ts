import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import os from 'node:os';
import { gitConfigEnv } from './git-read.js';
import { assessMergedEvidence } from './merged-evidence.js';
import { adjudicateChangeCheck } from './change-gate.js';
import { archiveFileAt, archiveSetUnchanged, type ArchiveInputSet } from './archive-inputs.js';
import path from 'node:path';
import { readConfig, resolveBasePaths, resolveKnowledgeTokenBudget, resolveScopedTestCommand, resolveTestCommand, resolveTierTestCommand } from './config.js';
import { readChangeMetadata } from './change-metadata.js';
import { loadModuleMap } from './knowledge-reader.js';
import { resolveLanguageScope } from './language-policy.js';
import { languagePolicyRule } from './constitution-rules.js';
import { FINGERPRINT_VERSION, EVIDENCE_SCOPE, type TestTier } from '../types/change.js';
import type { CurrentDriftAssessment } from '../types/drift-report.js';
import { DEFAULT_TEST_EVIDENCE_POLICY, type CurrentTestEvidenceAssessment, type TestEvidenceDecision, type TestEvidencePolicy } from '../types/station.js';
import { ConfigNotFound, PrerequisiteError } from '../types/errors.js';
import type { ProspecConfig } from '../types/config.js';
import { AGENT_CONFIGS } from '../types/skill.js';
import {
  buildDependencyRules,
  constitutionFallbackModuleMap,
  constitutionFallbackRules,
  evaluateChangeTestEvidence,
  runChecks,
} from './drift-checker.js';
import {
  collectArtifactLanguage,
  collectLanguagePolicyDrift,
  collectConstitutionRules,
  collectFeatureMapGovernance,
  collectGitTimestamps,
  collectImportEdges,
  collectKnowledgeSize,
  collectMarkdownLinks,
  collectMcpReadmeCounts,
  collectMetadataCompleteness,
  collectReqDefinitions,
  collectReqIdUniqueness,
  collectSpecCounters,
  collectReqReferences,
  collectReviewProvenance,
  collectDeltaSpecProvenance,
  collectDeltaSpecLandingFidelity,
  collectTaskStates,
  collectTestProvenance,
  collectChangeTestEvidence,
  readTestEvidenceRecord,
  selectionTier,
  computeEvidenceStates,
  computeTestState,
  collectBudgetOverrides,
  collectUnsupportedModulePaths,
  collectCanonicalDocDrift,
  collectSkillReferenceMap,
  isGitWorkTree,
} from './drift-sources.js';

/** Exact byte/membership fence around synchronous collectors, retained only in memory.
 * Facts themselves are also retained and re-collected; a later hash never certifies
 * an earlier verdict. Like input snapshots, this is not isolation from change/restore.
 */
function observeFiles(roots: string[], cwd: string, archive?: ArchiveInputSet): string {
  const hash = createHash('sha256');
  const visited = new Set<string>();
  const frame = (value: string | Buffer) => {
    const bytes = Buffer.from(value); const size = Buffer.alloc(8);
    size.writeBigUInt64BE(BigInt(bytes.length)); hash.update(size).update(bytes);
  };
  const visit = (file: string) => {
    frame(file);
    // Core bytes and rejected entries have their own phase-wide recheck.
    const relative = archive && path.relative(cwd, file).split(path.sep).join('/');
    if (archive && relative && archiveFileAt(archive, relative) !== undefined) return;
    let stat;
    try { stat = lstatSync(file); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      frame('absent'); return;
    }
    frame(String(stat.mode));
    if (stat.isSymbolicLink()) {
      frame(readlinkSync(file, { encoding: 'buffer' }));
      // Archive copies attachment links verbatim. Only draft presence affects admission.
      if (relative?.startsWith('.prospec/changes/')) {
        if (path.basename(file) === 'backfill-draft.md') frame(String(existsSync(file)));
        return;
      }
      const resolved = realpathSync(file);
      stat = lstatSync(resolved);
      // Keep the logical root so descendants still match the archive input set.
      if (relative !== '.prospec/changes') file = resolved;
    }
    if (stat.isDirectory()) {
      frame('directory');
      if (visited.has(file)) return;
      visited.add(file);
      for (const name of readdirSync(file).sort()) visit(path.join(file, name));
    } else if (stat.isFile()) frame(readFileSync(file));
    else throw new Error(`Unprovable assessment input: ${file}`);
  };
  for (const root of [...new Set(roots)].sort()) visit(root);
  return hash.digest('hex');
}

function gitConfiguration(cwd: string): { value: string; files: string[] } {
  try {
    const value = execFileSync('git', ['config', '--null', '--show-origin', '--list'], { cwd, env: gitConfigEnv(), encoding: 'utf8', stdio: 'pipe' });
    const fields = value.split('\0');
    const files: string[] = [];
    for (let i = 0; i + 1 < fields.length; i += 2) {
      const origin = fields[i]!;
      if (origin.startsWith('file:')) files.push(path.resolve(cwd, origin.slice(5)));
      const entry = fields[i + 1]!;
      if (entry.startsWith('core.excludesfile\n')) {
        const name = entry.slice('core.excludesfile\n'.length);
        files.push(path.resolve(cwd, name.startsWith('~/') ? path.join(os.homedir(), name.slice(2)) : name));
      }
    }
    // Git's default local excludes file remains an input even when no config names it.
    const localConfig = files.find((f) => f.endsWith(`${path.sep}config`) && !f.endsWith('.gitconfig'));
    if (localConfig) files.push(path.join(path.dirname(localConfig), 'info/exclude'));
    return { value, files };
  } catch { return { value: 'unavailable', files: [] }; }
}

export async function assessCurrentDrift(cwd: string, archive?: ArchiveInputSet, targets?: ReadonlyMap<string, string>): Promise<CurrentDriftAssessment> {
  const initDocs = await import('./init-docs.js');
  const configBytes = readFileSync(path.join(cwd, '.prospec.yaml'));
  const config = await readConfig(cwd);
  const configStable = configBytes.equals(readFileSync(path.join(cwd, '.prospec.yaml')));
  const paths = resolveBasePaths(config, cwd);
  const gitConfig = gitConfiguration(cwd);
  const roots = [path.join(cwd, '.prospec.yaml'), path.join(cwd, '.prospec/changes'),
    paths.baseDir, paths.knowledgePath, paths.specsPath, ...gitConfig.files,
    // Every configured host's shipped-skill root, INCLUDING one that does not
    // exist yet: `skill-reference-map` reads those directories, so a file added,
    // removed or rewritten there between collection and a gate's write is an
    // input change. `observeFiles` frames an absent path as `absent`, so an
    // expected-but-missing root is observed rather than silently skipped — which
    // is what lets a first sync landing mid-assessment turn the recheck false.
    ...configuredSkillRoots(config, cwd)];
  const observe = () => observeFiles(roots, cwd, archive);
  const unchanged = () => !archive || archiveSetUnchanged(cwd, archive);
  let observation: string | null;
  try { observation = observe(); } catch { observation = null; }
  const collect = () => {
    const paths = resolveBasePaths(config, cwd);
    const featuresDir = path.join(paths.specsPath, 'features');
    const markdownRoots = [paths.specsPath, paths.knowledgePath, paths.baseDir];

    // A successful Git-backed snapshot proves work-tree membership. Probe only
    // after failure to distinguish unprovable Git inputs from a non-Git project.
    const command = resolveTestCommand(config, cwd);
    const context = { config, configBytes, command };
    const states = computeEvidenceStates(cwd, context);
    const merged = archive && targets?.size ? assessMergedEvidence(cwd, context, states, archive, targets) : undefined;
    const forChange = merged?.forChange ?? states.forChange;
    const snapshot = states.repository;
    const { digest: currentDigest, clean: workingTreeClean } = snapshot;
    const inWorkTree = currentDigest !== null || isGitWorkTree(cwd);
    const inventory = states.inventory ?? new Error(snapshot.reason ?? 'capture failed');

    const moduleMap = loadModuleMap(paths.knowledgePath, cwd);
    const attributionMap = moduleMap ?? constitutionFallbackModuleMap();
    const dependencyRules = moduleMap
      ? buildDependencyRules(moduleMap)
      : constitutionFallbackRules();

    // module-map-keyed sources (health, declared-count veracity) share one honest
    // degrade when the map is absent — the constitution fallback is a direction
    // ruleset, not a knowledge claim, so facts for undeclared boundaries would be fabricated.
    const moduleMapMissing = <T extends object>(extra: T) =>
      ({
        available: false as const,
        reason: 'source unavailable: module-map.yaml not found — module boundaries unknown',
        ...extra,
      });

    // Canonical docs use the shared dynamically loaded renderer.

    const languageScope = resolveLanguageScope(config, cwd);
    const inputs = {
      reqDefinitions: collectReqDefinitions(featuresDir),
      reqIdUniqueness: collectReqIdUniqueness(featuresDir, cwd),
      reqReferences: collectReqReferences(markdownRoots, cwd, archive),
      links: collectMarkdownLinks(markdownRoots, cwd, archive),
      importEdges: collectImportEdges(cwd, attributionMap, {
        inventory, exclude: config.exclude, inWorkTree,
      }),
      dependencyRules,
      timestamps: moduleMap
        ? collectGitTimestamps(
            cwd,
            moduleMap,
            paths.knowledgePath,
            config.knowledge?.generated_artifacts ?? [],
            inWorkTree,
            { specsPath: paths.specsPath, inventory },
          )
        : moduleMapMissing({ modules: [] }),
      tasks: collectTaskStates(cwd, archive),
      // feature-map.yaml is the optional index; the collector reports it
      // unavailable when absent, so both governance checks skip (never a fabricated finding).
      featureMapGovernance: collectFeatureMapGovernance(
        featuresDir,
        paths.knowledgePath,
        cwd,
        attributionMap,
      ),
      mcpReadmeCounts: moduleMap
        ? collectMcpReadmeCounts(cwd, paths.knowledgePath, moduleMap)
        : moduleMapMissing({ claims: [] }),
      reviewProvenance: collectReviewProvenance(cwd, currentDigest, workingTreeClean, inWorkTree, forChange, archive),
      // No shared digest to pass: this one fingerprints each change's own
      // delta-spec, so the collector computes them per change.
      deltaSpecProvenance: collectDeltaSpecProvenance(cwd, archive),
      // Not audit-scoped: reads every in-progress change's delta-spec so an undeclared
      // landing-block drop surfaces before archive, sharing archive's comparison logic.
      deltaSpecLandingFidelity: collectDeltaSpecLandingFidelity(featuresDir, cwd, archive),
      metadataCompleteness: collectMetadataCompleteness(cwd, archive),
      budgetOverrides: collectBudgetOverrides(cwd),
      unsupportedModulePaths: collectUnsupportedModulePaths(cwd, paths.knowledgePath),
      knowledgeSize: collectKnowledgeSize(
        cwd,
        paths.baseDir,
        paths.knowledgePath,
        resolveKnowledgeTokenBudget(config),
        // The same list the index writers split on — a file the project promoted to
        // a core convention must be graded as L1, not as load-on-demand knowledge.
        config.knowledge?.additional_core_conventions ?? [],
        // Raw on purpose: the collector validates it and fails the check closed on a
        // malformed value, rather than the schema failing every config read.
        config.knowledge?.size_ratchet,
        inWorkTree,
      ),
      // The resolved command decides whether this check can apply at all — a project
      // with none skips honestly instead of failing a gate it can never satisfy.
      testProvenance: collectTestProvenance(
        cwd,
        command,
        states.test.digest,
        undefined,
        workingTreeClean,
        inWorkTree,
        states.test,
        forChange,
        archive,
      ),
      // The Constitution path comes from the canonical resolver, never re-derived here.
      constitutionRules: collectConstitutionRules(paths.constitutionPath, cwd),
      // Scan set comes from the SAME resolver the Constitution rule is generated
      // from, and is a deliberate subset of it — it enforces less than the rule
      // states but can never contradict it.
      artifactLanguage: collectArtifactLanguage(cwd, languageScope, archive),
      // Same scope again, compared against the very rule init would seed today —
      // the Constitution half of the entry config's "generated from this same path
      // set" (the entry config itself is regenerated by every agent sync, not read here).
      languagePolicyDrift: collectLanguagePolicyDrift(
        paths.constitutionPath,
        cwd,
        languageScope,
        languagePolicyRule(languageScope).description,
      ),
      // Same resolved features directory the REQ-definition and feature-map
      // collectors read — the counters are a fact about those very files.
      specCounters: collectSpecCounters(featuresDir, cwd),
      canonicalDocDrift: collectCanonicalDocDrift(config, cwd, initDocs),
      // Every configured host's shipped-skill deployment, read from disk: the
      // check compares what the registry declares against what an agent would
      // actually read, so an un-synced host is a finding rather than invisible.
      skillReferenceMap: collectSkillReferenceMap(config, cwd),
    };
    return { inputs, snapshot, decisions: merged?.decisions, anchors: merged && states.mergeBasis };
  };
  const collected = collect();
  const serialize = ({ inputs, anchors, decisions }: ReturnType<typeof collect>) => JSON.stringify({ inputs, anchors, decisions });
  const facts = serialize(collected);
  let stable = false;
  try { stable = unchanged() && gitConfig.value !== 'unavailable' && configStable && observation !== null && observation === observe(); } catch { /* fail closed */ }
  const report = runChecks({ ...collected.inputs, generatedAt: new Date().toISOString() });
  report.change_digest = collected.snapshot.digest;
  report.snapshot = { fingerprint_version: FINGERPRINT_VERSION, scope: EVIDENCE_SCOPE, ...(collected.snapshot.reason ? { reason: collected.snapshot.reason } : {}) };
  const mergeDecisions = collected.decisions;
  for (const [name, decision] of Object.entries(mergeDecisions ?? {})) {
    for (const kind of ['review', 'test'] as const) {
      if (!decision[kind].reused) continue;
      const verdict = adjudicateChangeCheck(report, `${kind}-provenance`, name);
      if (verdict.status !== 'pass') decision[kind] = {
        reused: false, reason: verdict.reason ?? verdict.findings[0]?.detail ?? 'Evidence did not pass the current gate',
      };
    }
  }
  return { report, snapshot: collected.snapshot, ...(mergeDecisions && { mergeDecisions }), recheck: () => {
    if (!stable) return false;
    try {
      if (observation !== observe() || gitConfiguration(cwd).value !== gitConfig.value) return false;
      const now = collect();
      return unchanged() && now.snapshot.digest === collected.snapshot.digest && serialize(now) === facts && observation === observe();
    } catch { return false; }
  } };
}

/**
 * The narrow, target-scoped test-evidence assessment the lifecycle gates use
 * (REQ-LIB-080): the shared policy over ONE change's live facts, plus a recheck
 * over exactly the inputs that verdict observed — the config bytes, the resolved
 * test command, the target's metadata bytes, its backfill draft and, when the
 * verdict rested on it, the effective test-input snapshot. It runs no drift collectors and
 * never spawns the suite. An exemption that needs no Git snapshot rechecks its
 * metadata and policy facts all the same. Unreadable config or metadata throws:
 * an I/O failure is a refusal upstream, never a fabricated no-command fact.
 *
 * Like `assessCurrentDrift`, this is an observed-boundary fence, not a
 * cross-process transaction: it cannot see a change that was fully restored
 * between two observations.
 */
export async function assessCurrentTestEvidence(
  cwd: string,
  changeName: string,
  tierPolicy: TestEvidencePolicy = DEFAULT_TEST_EVIDENCE_POLICY,
): Promise<CurrentTestEvidenceAssessment> {
  const configPath = path.join(cwd, '.prospec.yaml');
  // Bytes first, parse second, then prove the bytes did not move in between —
  // the order `assessCurrentDrift` uses. Parsing first would let a rewrite that
  // lands between the two reads leave `config` stale while the fence compares
  // the NEW bytes against themselves and passes.
  if (!existsSync(configPath)) throw new ConfigNotFound(configPath);
  const configBytes = readFileSync(configPath);
  const config = await readConfig(cwd);
  if (!configBytes.equals(readFileSync(configPath))) {
    throw new PrerequisiteError(
      '.prospec.yaml changed during the test-evidence assessment',
      'Retry once the configuration is stable — the verdict never lands on a command the observed bytes do not prove',
    );
  }
  // The command follows the recorded tier (REQ-LIB-118): only an entrance that
  // accepts scoped evidence judges a scoped record against the scoped command.
  const acceptsScoped = tierPolicy.acceptedTiers.includes('scoped');
  const tierOf = (record: Parameters<typeof selectionTier>[0]): TestTier =>
    acceptsScoped && selectionTier(record) === 'scoped' ? 'scoped' : 'full';
  const metadataPath = path.join(cwd, '.prospec', 'changes', changeName, 'metadata.yaml');
  // A missing record is collectChangeTestEvidence's to refuse, with its remediation.
  const tier: TestTier = acceptsScoped && existsSync(metadataPath)
    ? tierOf(readTestEvidenceRecord(readChangeMetadata(metadataPath, changeName).metadata as unknown as Record<string, unknown>))
    : 'full';
  const command = resolveTierTestCommand(config, cwd, tier);
  const draftPath = path.join(cwd, '.prospec', 'changes', changeName, 'backfill-draft.md');
  const capture = () => {
    const context = { config, configBytes, command };
    const inputs = config.test_evidence?.scope === 'change'
      ? computeEvidenceStates(cwd, context) : computeTestState(cwd, context);
    return {
      ...collectChangeTestEvidence(cwd, changeName, command, inputs),
      fullDigest: 'repository' in inputs ? inputs.repository.digest : undefined,
    };
  };
  const observed = capture();
  const facts = observed.facts;
  // The record moved between choosing the command and collecting the facts:
  // the verdict would judge one tier's record against another tier's command.
  const evaluated = tierOf(facts) === tier
    ? evaluateChangeTestEvidence(facts, tierPolicy)
    : { verdict: 'refuse' as const, knownFailure: false, reason: `test evidence for change "${changeName}" changed during the assessment — retry` };
  // A scoped attempt that could not run proves nothing once its key is gone and the
  // command judged here is the full one: the missing key never buys the no-command
  // exemption (REQ-LIB-118). A full command that is itself unavailable still exempts.
  const scopedKeyGone = tier === 'scoped' && resolveScopedTestCommand(config) === null;
  const decision = scopedKeyGone && evaluated.verdict === 'exempt' && evaluated.exemption === 'no-command'
    && facts.commandUnavailableReason == null
    ? scopedKeyGoneDecision(changeName, facts.scale === 'backfill' && facts.backfillDraftPresent)
    : evaluated;
  const factsJson = JSON.stringify(facts);
  return {
    facts,
    decision,
    ...(observed.scopedReview && { scopedReview: observed.scopedReview }),
    recheck: () => {
      try {
        if (!configBytes.equals(readFileSync(configPath))) return false;
        if (resolveTierTestCommand(config, cwd, tier) !== command) return false;
        if (existsSync(draftPath) !== facts.backfillDraftPresent) return false;
        const now = capture();
        return observed.fullDigest === now.fullDigest && observed.metadataBytes.equals(now.metadataBytes)
          && tierOf(now.facts) === tier && JSON.stringify(now.facts) === factsJson && observed.scopedReview?.digest === now.scopedReview?.digest;
      } catch {
        return false;
      }
    },
  };
}

/**
 * Insufficient evidence, as `evaluateChangeTestEvidence` grades it: refused, or
 * exempted for a proven backfill (REQ-LIB-080) — never the no-command exemption.
 */
function scopedKeyGoneDecision(changeName: string, provenBackfill: boolean): TestEvidenceDecision {
  const reason = `scoped test attempt for change "${changeName}" could not run and test_evidence.scoped_command is no longer configured — run \`prospec check --record-tests --change ${changeName}\``;
  return provenBackfill
    ? { verdict: 'exempt', exemption: 'proven-backfill', reason }
    : { verdict: 'refuse', knownFailure: false, reason };
}

/**
 * The deployment roots of every configured agent, deduplicated by path — the
 * directories `collectSkillReferenceMap` reads. Absent roots are included on
 * purpose: they are expected locations whose appearance is itself a change.
 */
function configuredSkillRoots(config: ProspecConfig, cwd: string): string[] {
  return [
    ...new Set(
      (config.agents ?? [])
        .map((agent) => AGENT_CONFIGS[agent as keyof typeof AGENT_CONFIGS]?.skillPath)
        .filter((skillPath): skillPath is string => typeof skillPath === 'string'),
    ),
  ]
    .sort()
    .map((skillPath) => path.join(cwd, skillPath));
}
