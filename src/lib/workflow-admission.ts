import {
  forbiddenArtifacts,
  type ChangeMetadata,
  type ChangeScale,
  type ChangeStatus,
  type EscalationHistory,
  type GateResult,
  type VerifyGrade,
} from '../types/change.js';
import { PrerequisiteError } from '../types/errors.js';
import { hasVerificationGrade, latestVerifierResult } from './escalation.js';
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

export function requireTransition(metadata: ChangeMetadata, target: ChangeStatus, history: EscalationHistory): void {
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
  if (result === 'FAIL' || verifierPending(status, scale, result)) {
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
