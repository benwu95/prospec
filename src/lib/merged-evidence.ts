import { MergeProofSchema, type MergeBasis, type MergeProof } from '../types/change.js';
import type { ChangeEvidenceStates, EvidenceStates, MergeDecision, TestInputState } from '../types/drift-report.js';
import { acceptedInputs, type ArchiveInputSet } from './archive-inputs.js';
import { resolveTestEvidenceSettings } from './config.js';
import { projectHistoricalInputs, type TestInputContext } from './drift-sources.js';
import { canonicalDigest } from './escalation.js';
import { verifyMergeHistory, withHistoricalTree } from './git-tree-inputs.js';
import { resolveProjectTestCommand } from './project-runner.js';
import { parseYaml } from './yaml-utils.js';

type Kind = keyof ChangeEvidenceStates;
type RecordIdentity = { attempt_id?: string; digest: string; scope_digest?: string };
type EvidenceRecord = RecordIdentity & { merge_proof?: unknown };

export function mergeProof(name: string, kind: Kind, basis: MergeBasis | undefined, record: RecordIdentity): { merge_proof?: MergeProof } {
  const { attempt_id, digest, scope_digest } = record;
  if (!basis?.paths.length || !attempt_id || !digest || !scope_digest) return {};
  const binding = canonicalDigest({ name, kind, basis, attempt_id, digest, scope_digest });
  return { merge_proof: { version: 1, ...basis, binding } };
}

export function readMergeProof(name: string, kind: Kind, record?: EvidenceRecord): MergeBasis {
  const parsed = MergeProofSchema.safeParse(record?.merge_proof);
  if (!parsed.success || !record) throw new Error('Missing or unsupported merge proof');
  const { head, tip, ancestor, paths, binding } = parsed.data;
  const basis = { head, tip, ancestor, paths };
  if (mergeProof(name, kind, basis, record).merge_proof?.binding !== binding) {
    throw new Error('Proof does not match this change, attempt and evidence');
  }
  return basis;
}

export function unavailableMerge(target: string, reason: string, scope = 'unknown'): MergeDecision {
  return { target, scope, review: { reused: false, reason }, test: { reused: false, reason } };
}

function historical(cwd: string, context: TestInputContext, oid: string, paths: string[], name: string, related: unknown) {
  return withHistoricalTree(cwd, oid, tree => {
    let command: string | null = null;
    try { command = resolveProjectTestCommand(context.config, cwd, tree.read); }
    catch { /* Missing command inputs affect tests alone. */ }
    const pair = projectHistoricalInputs(cwd, { ...context, command }, paths, tree, name, related);
    if (!command) pair.test = { ...pair.test, digest: null, reason: 'Historical command unavailable' };
    return pair;
  });
}

function compare(source: string, state: TestInputState, record?: EvidenceRecord) {
  if (!state.digest || state.digest !== record?.digest || state.identity.scopeDigest !== record.scope_digest) {
    throw new Error(`${source}: ${state.reason ?? 'inputs differ from recorded evidence'}`);
  }
}

export function assessMergedEvidence(
  cwd: string, context: TestInputContext, states: EvidenceStates, archive: ArchiveInputSet, targets: ReadonlyMap<string, string>,
) {
  const decisions: Record<string, MergeDecision> = Object.create(null);
  const replacements = new Map<string, ChangeEvidenceStates>();
  const { scope, mergeReuse } = resolveTestEvidenceSettings(context.config);
  for (const [name, target] of targets) {
    const { forChange, mergeBasis, replay } = states;
    const decision = unavailableMerge(target, scope === 'change'
      ? 'test_evidence.reuse_after_merge is false' : 'Requires change scope', scope);
    decisions[name] = decision;
    if (!mergeReuse) continue;
    const bytes = acceptedInputs(archive, name)?.['metadata.yaml'];
    if (!forChange || !mergeBasis || !replay || !bytes) {
      decisions[name] = unavailableMerge(target, states.test.reason ?? 'Missing target or current Git observation', scope);
      continue;
    }
    let metadata;
    try {
      metadata = parseYaml<{ related_modules?: unknown; review_provenance?: EvidenceRecord; test_provenance?: EvidenceRecord }>(bytes.toString('utf8'));
    } catch {
      decisions[name] = unavailableMerge(target, 'Unreadable change metadata', scope);
      continue;
    }
    const related = metadata?.related_modules;
    const ordinary = forChange(name, related);
    const projected = { ...ordinary };
    const history = new Map<string, { feature: ChangeEvidenceStates; landed: ChangeEvidenceStates; live: ChangeEvidenceStates }>();
    for (const kind of ['review', 'test'] as const) {
      try {
        const record = metadata?.[`${kind}_provenance`];
        const basis = readMergeProof(name, kind, record);
        if (!ordinary[kind].digest) throw new Error(ordinary[kind].reason ?? 'Current capture is unprovable');
        const key = JSON.stringify(basis);
        let comparison = history.get(key);
        if (!comparison) {
          const second = verifyMergeHistory(cwd, target, basis, mergeBasis);
          comparison = {
            feature: historical(cwd, context, second, basis.paths, name, related),
            landed: historical(cwd, context, target, basis.paths, name, related),
            live: replay(name, related, basis.paths),
          };
          history.set(key, comparison);
        }
        compare('Feature parent', comparison.feature[kind], record);
        compare('Merge result', comparison.landed[kind], record);
        compare('Current selection', comparison.live[kind], record);
        projected[kind] = comparison.live[kind];
        decision[kind] = { reused: true, reason: 'Feature, merge and current inputs match' };
      } catch (error) {
        decision[kind].reason = error instanceof Error ? error.message : String(error);
      }
    }
    replacements.set(name, projected);
  }
  const original = states.forChange;
  return {
    decisions,
    forChange: original && ((name: string, related: unknown) => replacements.get(name) ?? original(name, related)),
  };
}
