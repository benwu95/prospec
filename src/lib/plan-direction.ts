import {
  forbiddenArtifacts,
  type ChangeMetadata, type DirectionAssessment, type EscalationHistory,
  type PlanDirectionRequest, type PlanSignoffOption,
} from '../types/change.js';
import { checkCandidateSet } from './artifact-validators.js';
import { isPreImplementationCapture } from './acceptance-baseline.js';
import { canonicalDigest, hasPlanSignoffAfterVerifier, latestStampedVerifierEntry } from './escalation.js';
import type { CandidateFiles } from './plan-candidates.js';

export interface Comparison {
  digest: string;
  recommendation: PlanSignoffOption;
  options: PlanSignoffOption[];
}

export function compareDirections(metadata: ChangeMetadata, files: CandidateFiles): Comparison | undefined {
  if (files.unreadable) return undefined;
  if (metadata.scale !== 'full' && !files.decision && !files.candidates.length) {
    return { digest: canonicalDigest(null), recommendation: 'plan', options: ['plan'] };
  }
  const { ok, valid, decision } = checkCandidateSet(files.candidates, files.decision);
  if (!ok || decision.state !== 'valid') return undefined;
  const payload = decision.payload;
  const options: PlanSignoffOption[] = valid.map(candidate => candidate.id);
  if (options.length >= 2 && payload.hybrid_recommendation?.trim()) options.push('hybrid');
  return {
    digest: canonicalDigest({ candidates: valid, decision: { ...payload, graded_by: undefined } }),
    recommendation: payload.recommended_option,
    options,
  };
}

// Later amendments belong to the scope-change audit. The original direction
// remains bound to the acceptance history at the plan → tasks boundary.
function directionAcceptance({ acceptance, status }: ChangeMetadata) {
  if (!acceptance || isPreImplementationCapture(status)) return acceptance ?? null;
  const revisions = acceptance.revisions.filter(rev => isPreImplementationCapture(rev.captured_status));
  if (revisions.length === acceptance.revisions.length) return acceptance;
  if (!revisions.length) return null;
  return { ...acceptance, revisions, current_revision: revisions.at(-1)?.revision };
}

export function directionRequest(
  metadata: ChangeMetadata, comparison: Comparison, scope: string, newDecision: boolean,
  position = metadata.plan_directions?.length ?? 0,
): PlanDirectionRequest {
  const request = {
    kind: 'request', scope, new_decision: newDecision,
    scale: metadata.scale === 'full' ? 'full' : 'standard',
    acceptance_digest: canonicalDigest(directionAcceptance(metadata)),
    comparison_digest: comparison.digest,
    recommended_option: comparison.recommendation,
  } as const;
  return { ...request, request_id: canonicalDigest({ change: metadata.name, position, request }) };
}

export function latestDirection({ plan_directions: entries = [] }: Pick<ChangeMetadata, 'plan_directions'>) {
  const position = entries.findLastIndex(entry => entry.kind === 'request');
  const request = entries[position];
  const last = entries.at(-1);
  const selection = last?.kind === 'answer' && last.request_id === request?.request_id ? last.selected_option : undefined;
  return { position, request: request?.kind === 'request' ? request : undefined, selection };
}

export function assessPlanDirection(
  metadata: ChangeMetadata, paused: boolean, history: EscalationHistory, digest: string, comparison?: Comparison,
): DirectionAssessment {
  const { scale = 'standard', quality_log: log } = metadata;
  if (forbiddenArtifacts(scale).includes('plan.md')) return { state: 'unneeded' };
  const { request, selection, position } = latestDirection(metadata);
  const entries = metadata.plan_directions ?? [];
  if (!entries.length) {
    if (!paused) return { state: 'unneeded' };
    if (hasPlanSignoffAfterVerifier(log, history, { scale, digest })) return { state: 'complete' };
    return { state: 'choice', invalidComparison: !comparison };
  }
  if (!request || entries.length !== position + (selection ? 2 : 1)) return { state: 'choice', stale: true };
  if (!paused && !selection && !request.new_decision) return { state: 'unneeded' };
  if (!comparison || (selection && !comparison.options.includes(selection)) ||
      directionRequest(metadata, comparison, request.scope, request.new_decision, position).request_id !== request.request_id) {
    return { state: 'choice', request, selection, stale: true, invalidComparison: !comparison };
  }
  if (!selection) return { state: 'choice', request };
  const report = latestStampedVerifierEntry(log, 'prospec-plan');
  const evidence = report?.direction;
  const current = evidence?.request_id === request.request_id && evidence.selected_option === selection &&
    report?.audited_option === (selection === 'plan' ? undefined : selection);
  const mandatory = current ? evidence.mandatory : [];
  const complete = current && report?.attempt_id && report.accepted?.request_id === report.attempt_id &&
    report.audited_plan_digest === digest && report.verifier_verdict !== 'FLAWS' && report.result !== 'FAIL' &&
    !mandatory.length;
  return { state: complete ? 'complete' : 'verify', request, selection, mandatory };
}
