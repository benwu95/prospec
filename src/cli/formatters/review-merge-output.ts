import { describeReviewRound } from '../../types/change.js';
import { REVIEW_LIMIT_GUIDANCE, REVIEW_ROUNDS_MAX } from '../../types/cascade.js';
import { formatEscalationDecision } from './error-output.js';
import pc from 'picocolors';
import type { LogLevel } from '../../types/config.js';
import type { ReviewMergeResult } from '../../services/review-merge.service.js';
import { sanitizeTerminal } from './sanitize.js';
import { formatDelegationSettlement } from './delegation-settlement-output.js';
import { formatEscapingNotice } from './escaping-notice.js';
import { formatTestGateWarning } from './test-gate-output.js';

/**
 * Format the ReviewMergeResult: where the round landed, this round's counts, and
 * the round's criticals as a bounded digest.
 *
 * The merged table in review.md also carries findings omitted from this round.
 * Evidence prose stays there. Each critical includes its reproduction command.
 */
export function formatReviewMergeOutput(
  result: ReviewMergeResult,
  logLevel: LogLevel = 'normal',
): void {
  if (logLevel === 'quiet') return;

  const { round } = result;
  const evidence =
    result.evidenceBlocks > 0 ? `, ${result.evidenceBlocks} evidence block(s)` : '';

  const roundMetrics: string[] = [
    `round=${round.roundNumber}`,
    ...(result.circuitBreaker?.maxReviewRounds === undefined ? [] : [
      `in_loop=${result.circuitBreaker.reviewRounds}`,
      `critical_threshold=${result.circuitBreaker.maxReviewRounds}`,
    ]),
    `criticals_found=${round.criticals_found}`,
    `criticals_fixed=${round.criticals_fixed}`,
    `majors=${round.majors}`,
  ];
  if (round.roundNumber > 1 && round.fixInducedRatio !== undefined) {
    roundMetrics.push(`fix_induced_ratio=${(round.fixInducedRatio * 100).toFixed(1)}%`);
  }

  const lines = [
    `${pc.green('✓')} ${result.replay ? 'Accepted replay; current review is' : 'Merged review round into'} ${pc.cyan(sanitizeTerminal(result.reviewPath))} (${result.totalRows} row(s) cumulative${evidence})`,
    `  round: ${roundMetrics.join(' · ')}`,
  ];
  const scope = result.reviewScope;
  if (scope) {
    lines.push(`  review: prefix=${scope.prefix} · ${describeReviewRound({ ...scope, round: round.roundNumber })} · limit=${scope.limit}`);
    if (scope.major_stop) {
      lines.push(scope.in_loop >= REVIEW_ROUNDS_MAX
        ? `  Unresolved majors at the loop limit. ${REVIEW_LIMIT_GUIDANCE}`
        : '  Unresolved majors reached --max-rounds. Stop for human direction before raising it for another round.');
    }
  }
  if (result.criticals.length > 0) {
    lines.push(`  ${pc.bold('criticals to verify before any fix')}:`);
    for (const c of result.criticals) {
      const id = c.id === undefined ? '' : `${sanitizeTerminal(c.id)} · `;
      lines.push(
        `    ${id}${sanitizeTerminal(c.location)} · ${sanitizeTerminal(c.lens)} — ${sanitizeTerminal(c.summary)}`,
      );
      if (c.repro !== undefined) {
        lines.push(`      repro: ${pc.cyan(sanitizeTerminal(c.repro))}`);
      }
    }
  }

  if (result.circuitBreaker?.tripped && result.circuitBreaker.escalationReport) {
    const rep = result.circuitBreaker.escalationReport;
    lines.push('');
    lines.push(`${pc.red('🚨 Circuit Breaker Tripped')}: ${pc.bold(sanitizeTerminal(rep.message))}`);
    lines.push(`   Type: ${pc.yellow(sanitizeTerminal(rep.type))}`);
    if (rep.decision) lines.push(...formatEscalationDecision(rep.decision));
    if (!rep.decision && rep.tradeoffOptions.length > 0) {
      lines.push(`   ${pc.bold('Recommended Trade-off Options')}:`);
      for (const opt of rep.decision ? [] : rep.tradeoffOptions) {
        lines.push(`     • ${sanitizeTerminal(opt)}`);
      }
    }
  }

  const warning = formatTestGateWarning(result.testGate);
  if (warning !== undefined) lines.push(warning);
  const notice = formatEscapingNotice(result.escapedCells);
  if (notice !== undefined) lines.push(notice);
  lines.push(...formatDelegationSettlement(result.delegation));
  lines.push(
    `${pc.dim('→')} Close the round with ${pc.cyan('`prospec change log --skill prospec-review …`')}`,
  );
  process.stdout.write(lines.join('\n') + '\n');
}
