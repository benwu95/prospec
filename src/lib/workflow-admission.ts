import {
  forbiddenArtifacts,
  type ChangeMetadata,
  type ChangeScale,
  type ChangeStatus,
  type EscalationHistory,
  type DirectionAssessment,
  type GateResult,
  type VerifyGrade,
} from '../types/change.js';
import { PrerequisiteError } from '../types/errors.js';
import { hasVerificationGrade, latestVerifierResult, verifierConfirmation } from './escalation.js';
import { gradeAdvancesStatus } from './verify-grade.js';

type PlanningStation = 'plan' | 'tasks';

export function verifierPending(
  station: PlanningStation,
  scale: ChangeScale | undefined,
  result: GateResult | null,
): boolean {
  return result === null && !forbiddenArtifacts(scale).includes(`${station}.md`);
}

export function requireCompatibleScale(metadata: ChangeMetadata, target: ChangeScale): void {
  if (metadata.status === 'story') return;
  const from = forbiddenArtifacts(metadata.scale);
  const to = forbiddenArtifacts(target);
  if (['plan.md', 'tasks.md'].some(file => from.includes(file) !== to.includes(file))) {
    throw new PrerequisiteError(
      'Cannot change the required planning stations after story',
      'Keep the current scale or start a new story with the intended scale',
    );
  }
}

export function pendingEscalation(history?: EscalationHistory): boolean {
  return history?.pending != null;
}

export function nextWorkflowTarget({ status, scale }: ChangeMetadata): ChangeStatus | undefined {
  const forbidden = forbiddenArtifacts(scale);
  const hasPlan = !forbidden.includes('plan.md');
  const hasTasks = !forbidden.includes('tasks.md');
  if (status === 'story') return hasPlan ? 'plan' : hasTasks ? 'tasks' : 'implemented';
  if (status === 'plan' && hasPlan && hasTasks) return 'tasks';
  if (status === 'tasks' && hasTasks) return 'implemented';
  return undefined;
}

export function planChoiceGate(direction?: DirectionAssessment): string {
  const request = direction?.request;
  if (request && !direction.stale && !direction.invalidComparison) {
    return `After an explicit reply, run \`prospec change direction --select <option> --request-id ${request.request_id} --note <reply>\``;
  }
  const repair = direction?.invalidComparison ? 'Repair the comparison with `prospec validate candidates`. ' : '';
  const renewed = request?.new_decision || direction?.selection ? ' --new-decision' : '';
  return `${repair}Prepare the Phase 4 choice and run \`prospec change direction --request <scope>${renewed}\``;
}

export function confirmationGate(
  station: PlanningStation, halted: boolean, direction?: DirectionAssessment,
): string {
  const command = `prospec change log --skill prospec-${station} --verifier-report <file>`;
  const renewed = station === 'plan' && direction?.selection && !direction.mandatory?.length;
  const pause = halted ? 'Wait for an explicit decision on all mandatory corrections before rechecking. ' : '';
  const inputs = station === 'plan' ? 'the candidates, recommendation or other external inputs' : 'external inputs';
  const action = renewed ? 'Run a full audit for the new direction.'
    : `Run a full audit if ${inputs} changed or the previous report or snapshot is unusable. Otherwise confirm only mandatory corrections and subsequent edits.`;
  const flags = halted ? ' --resolve-attempt <id> --resolution <reason>' : '';
  return `${pause}${action} Record the report via \`${command}${flags}\``;
}

export function requireTransition(
  metadata: ChangeMetadata, target: ChangeStatus, history: EscalationHistory, direction: DirectionAssessment | undefined,
  maxConfirmations: number,
): void {
  const { status, scale } = metadata;
  if (pendingEscalation(history)) {
    throw new PrerequisiteError('Pending escalation blocks advancement', 'Run `prospec status` and resolve the pending event');
  }

  if (target !== nextWorkflowTarget(metadata)) {
    throw new PrerequisiteError(
      `Cannot advance from ${status} to ${target} at scale ${scale ?? 'standard'}`,
      'Run `prospec status` and complete the required stations in order',
    );
  }

  if (status !== 'plan' && status !== 'tasks') return;
  const skill = `prospec-${status}` as const;
  const result = latestVerifierResult(metadata.quality_log, skill, history);
  if (status === 'plan' && result !== 'FAIL' && (!direction || direction.state === 'choice')) {
    throw new PrerequisiteError('Resolve the plan direction before verification', planChoiceGate(direction));
  }
  const confirmation = verifierConfirmation(metadata.quality_log, skill, maxConfirmations);
  if (confirmation) {
    throw new PrerequisiteError(
      `${skill} has outstanding mandatory corrections. Run \`prospec status\` for the items and attempt ID`,
      confirmationGate(status, confirmation.halted, direction),
    );
  }
  if (result === 'FAIL' || verifierPending(status, scale, result) || direction?.state === 'verify') {
    throw new PrerequisiteError(
      `${skill} requires a verifier PASS or WARN before advancing to ${target}`,
      `Record the verifier report with \`prospec change log --skill ${skill} --verifier-report <file>\``,
    );
  }
}

export const REVIEWABLE_STATUSES: readonly ChangeStatus[] = ['implemented', 'verified'];

export function requireReviewableStatus(status: ChangeStatus): void {
  if (!REVIEWABLE_STATUSES.includes(status)) {
    throw new PrerequisiteError(
      `Review evidence and verification require ${REVIEWABLE_STATUSES.join(' or ')} status (found ${status})`,
      'Run `prospec status` and complete implementation before recording evidence',
    );
  }
}

export function lastVerifyGrade(log: ReadonlyArray<{ skill: string; grade?: VerifyGrade }> | undefined): VerifyGrade | null {
  return log?.findLast(hasVerificationGrade)?.grade ?? null;
}

export function gradeBelowBar(grade: VerifyGrade | null): boolean {
  return grade !== null && !gradeAdvancesStatus(grade);
}

export function archiveRefusal(status: string, history: EscalationHistory, grade: VerifyGrade | null): string | null {
  if (status !== 'verified') return 'Only verified changes can be archived. Run `prospec verify record` first';
  if (pendingEscalation(history)) return 'Pending escalation blocks archive. Run `prospec status` and resolve the pending event';
  if (gradeBelowBar(grade)) return `[VERIFY_GRADE_BELOW_BAR] Latest grade ${grade} blocks archive. Re-run prospec-verify to earn S or A`;
  return null;
}
