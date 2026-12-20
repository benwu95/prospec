import { formatPremiseNotice } from './premise-output.js';
import { formatEscalationDecision, formatEscalationHistoryLines } from './error-output.js';
import pc from 'picocolors';
import type { LogLevel } from '../../types/config.js';
import type { VerifyRecordResult } from '../../services/verify-record.service.js';
import type { VerifyContextResult } from '../../services/verify-context.service.js';
import { sanitizeTerminal, singleLine } from './sanitize.js';
import { formatEvidenceScope, formatTestEvidenceReuse } from './test-gate-output.js';
import { formatDelegationSettlement } from './delegation-settlement-output.js';

/** Format the VerifyRecordResult: the two ledgers, the grade, the status effect. */
export function formatVerifyRecordOutput(
  result: VerifyRecordResult,
  logLevel: LogLevel = 'normal',
): void {
  if (logLevel === 'quiet') return;

  const machine = result.dimensions.filter((d) => d.adjudicator === 'machine');
  const judgment = result.dimensions.filter((d) => d.adjudicator === 'judgment');
  const gradeColor = result.grade === 'S' || result.grade === 'A' ? pc.green : result.grade === 'B' ? pc.yellow : pc.red;

  const lines: string[] = [
    `Machine ledger:  ${machine.map((d) => `${sanitizeTerminal(d.name)}=${d.result}`).join(' · ')}`,
    `Judgment ledger: ${judgment.map((d) => `${sanitizeTerminal(d.name)}=${d.result}`).join(' · ')}`,
    `Quality Grade: ${gradeColor(result.grade)} (result: ${result.result})`,
  ];
  if (result.evidenceScope) lines.push(formatEvidenceScope(result.evidenceScope));
  if (result.testReuse) lines.push(formatTestEvidenceReuse(result.testReuse));
  lines.push(...formatPremiseNotice(result.premise));
  if (result.replay) lines.unshift('Accepted replay — no new grade or grant consumption; missing evidence may be repaired');
  lines.push(...(result.escalation ? formatEscalationDecision(result.escalation) : []), ...formatEscalationHistoryLines(result.escalationHistory));
  if (result.coverageSummary !== undefined) {
    lines.push(`Requirements coverage: ${sanitizeTerminal(result.coverageSummary)}`);
  }
  // The self-verification grade cap: a separate signal from the WARN ledger, so
  // it is surfaced on its own line with the remedy the developer needs.
  if (result.selfVerifiedCap !== undefined) {
    const dims = result.selfVerifiedCap.dimensions.map((n) => sanitizeTerminal(n)).join(', ');
    lines.push(pc.yellow(`Grade capped below S — graded in-session: ${dims}`));
    lines.push(pc.dim(`  ${sanitizeTerminal(result.selfVerifiedCap.remedy)}`));
  }
  if (result.warnings.length > 0) {
    lines.push(`Warnings (${result.warnings.length}):`);
    for (const w of result.warnings) lines.push(`  - ${sanitizeTerminal(w)}`);
  }
  if (result.advisories?.length) {
    lines.push(`Advisories (${result.advisories.length}, outside the WARN budget):`);
    for (const item of result.advisories) lines.push(`  - ${singleLine(item)}`);
  }
  // Named, never inlined: the grader's evidence went to an artifact precisely so
  // it does not travel back through a context. Telling the developer where it
  // landed is the whole report it gets here.
  if (result.evidencePath !== undefined) {
    lines.push(`${result.testReuse || result.evidenceScope ? 'Verification' : 'Judgment'} evidence: ${pc.cyan(sanitizeTerminal(result.evidencePath))}`);
  }
  lines.push(...formatDelegationSettlement(result.delegation));
  const changeName = sanitizeTerminal(result.changeName);
  // Distinguish "already verified" from "grade too low" — a re-run at S/A must
  // not read as a failed gate.
  lines.push(
    result.statusAdvanced
      ? `${pc.green('✓')} ${changeName}: status → verified`
      : result.gradeGraduates
        ? `${pc.green('✓')} ${changeName}: already verified — status unchanged`
        : `${pc.yellow('●')} ${changeName}: status unchanged (only S/A graduate)`,
  );
  if (result.gradeGraduates) lines.push('Pending archive — preview with prospec archive --pending --dry-run');
  process.stdout.write(lines.join('\n') + '\n');
}

/** Format the VerifyContextResult for terminal output. */
export function formatVerifyContextOutput(
  result: VerifyContextResult,
  logLevel: LogLevel = 'normal',
): void {
  if (logLevel === 'quiet') return;

  const lines: string[] = [
    `Verification context prepared for ${sanitizeTerminal(result.changeName)}`,
    `Context file: ${pc.cyan(sanitizeTerminal(result.contextPath))}`,
    `Context ID:   ${pc.dim(sanitizeTerminal(result.contextId))}`,
  ];
  if (result.evidenceScope) lines.push(formatEvidenceScope(result.evidenceScope));

  process.stdout.write(lines.join('\n') + '\n');
}

