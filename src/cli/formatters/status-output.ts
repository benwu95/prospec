import { describeReviewRound } from '../../types/change.js';
import { formatPremiseNotice } from './premise-output.js';
import { formatEscalationDecision, formatEscalationHistoryLines } from './error-output.js';
import pc from 'picocolors';
import type { LogLevel } from '../../types/config.js';
import type { HumanHaltCode, StatusReport } from '../../types/status.js';
import { isHumanHaltCode, ROUTE_TARGET_SKILLS } from '../../types/status.js';
import { DRIFT_REPORT_FILENAME } from '../../types/drift-report.js';
import { sanitizeTerminal, singleLine } from './sanitize.js';
import { formatEvidenceScope } from './test-gate-output.js';
import { formatVerifierConfirmation } from './change-log-output.js';

/**
 * Format the StatusReport for terminal output.
 *
 * Output structure:
 * 1. Clean state (no in-flight changes), or
 * 2. Per change: name + scale, status/current station, the registered issue
 *    reference (only when one exists), suggested next skill, the actionable skill
 *    identity and its file fallback, the context-boundary line, blocking gates, reasons
 * 3. Unroutable records (malformed metadata) — reported, never dropped
 */
/** Each human halt's `next:` / `action:` lines — a `Record`, so a halt code without lines fails typecheck. */
const HALT_LINES: Record<HumanHaltCode, { color: (s: string) => string; next: string; action: string }> = {
  ESCALATE_TO_HUMAN: {
    color: pc.red,
    next: '— HALT (escalated to human)',
    action: 'human intervention required; inspect the persisted escalation decision',
  },
  AWAITING_HUMAN_PLAN_SIGNOFF: {
    color: pc.yellow,
    next: '— HALT (awaiting human plan sign-off)',
    action: 'resolve the Phase 4 direction before verification. Follow the gate below and wait for an explicit reply',
  },
  KNOWLEDGE_INPUT_INVALID: {
    color: pc.red,
    next: '— HALT (knowledge-sync input needs repair)',
    action: 'repair the knowledge-sync input each reason names, then re-run `prospec status`',
  },
  AWAITING_HUMAN_VERIFIER_DECISION: {
    color: pc.yellow,
    next: '— HALT (awaiting human verifier decision)',
    action: 'present all outstanding corrections and wait for an explicit decision before dispatching another verifier',
  },
};

const CONTEXT_BOUNDARY_LINE =
  "the next step starts from this output and the change's artifacts; a new context is preferred when moving on from another station";

export function formatStatusJson(report: StatusReport): void {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

export function formatStatusOutput(report: StatusReport, logLevel: LogLevel): void {
  if (logLevel === 'quiet') return;

  if (report.diagnostic) console.log(pc.yellow(`Warning: ${singleLine(report.diagnostic)}`));

  for (const attempt of report.abandoned ?? []) {
    console.log(`Abandoned history: ${sanitizeTerminal(attempt.archive)} — ${sanitizeTerminal(attempt.reason)}`);
  }

  if (report.clean) {
    console.log(`${pc.green('✓')} No in-progress changes — \`.prospec/changes/\` is clean`);
    if (report.drift) {
      console.log('');
      if (report.drift.state === 'findings') {
        console.log(
          `${pc.yellow('●')} ${report.drift.count} drift finding(s) in the current report`,
        );
        console.log(
          `  action:  run ${pc.cyan(report.drift.recommendation)} to draft fix changes`,
        );
      } else {
        const why =
          report.drift.reason === 'stale'
            ? 'differs from current content or workflow facts'
            : report.drift.reason === 'unprovable'
              ? 'cannot prove current evidence (legacy fingerprint or unreadable inputs)'
              : 'could not be read';
        console.log(`${pc.yellow('●')} \`${DRIFT_REPORT_FILENAME}\` ${why}`);
        console.log(`  action:  run ${pc.cyan(report.drift.recommendation)} to regenerate it`);
      }
    }
    return;
  }

  console.log(pc.bold('In-progress changes (deterministic routing from _status-lifecycle.md)'));

  for (const draft of report.backfillDrafts ?? []) {
    console.log(`  ${sanitizeTerminal(draft.name)} — backfill draft awaiting human review`);
    console.log('  action:  use prospec-backfill-spec to review the draft, resolve clarifications and confirm the feature slug');
  }

  if (report.verifiedCount) {
    console.log(`${report.verifiedCount} verified — preview with prospec archive --pending --dry-run`);
  }

  for (const change of report.changes) {
    console.log('');
    console.log(
      `${pc.green('●')} ${sanitizeTerminal(change.name)}  ${pc.dim(`[${change.scale}]`)}`,
    );
    console.log(`  status:  ${pc.cyan(change.status)} (completed station: ${change.current})`);
    if (change.archiveWaitDays !== undefined) {
      const days = change.archiveWaitDays;
      console.log(`  archive wait: ${days === null ? 'unknown' : `${days} UTC day${days === 1 ? '' : 's'}`}`);
    }
    if (change.review) {
      const history = change.review.rounds.map(describeReviewRound);
      console.log(`  review:  prefix=${change.review.fullLensRounds}${history.length ? ' · ' + history.join(' · ') : ''}`);
    }
    if (change.evidenceScope) console.log(`  ${formatEvidenceScope(change.evidenceScope)}`);
    if (change.issue !== undefined) {
      console.log(`  issue:   ${sanitizeTerminal(change.issue)}`);
    }
    if (change.testTier === 'scoped') {
      console.log(`  tests:   ${pc.yellow('scoped tier')} (review merge only) — implemented and verify need a full \`prospec check --record-tests\``);
    }
    for (const line of formatPremiseNotice(change.premise)) console.log(`  ${line}`);
    const { request, selection, mandatory } = change.direction ?? {};
    if (request) {
      console.log(`  request: ${singleLine(request.request_id)} — ${singleLine(request.scope)}`);
      if (selection) console.log(`  choice:  ${sanitizeTerminal(selection)}`);
      if (!change.confirmation) {
        for (const item of mandatory ?? []) console.log(`  fix:     ${singleLine(item)}`);
      }
    }
    if (change.confirmation) {
      for (const line of formatVerifierConfirmation(change.confirmation)) console.log(`  ${line}`);
    }
    if (change.next === null) {
      if (isHumanHaltCode(change.code)) {
        const halt = HALT_LINES[change.code];
        console.log(`  next:    ${halt.color(halt.next)}`);
        console.log(`  action:  ${halt.color('HALT')} — ${halt.action}`);
      } else {
        console.log(`  next:    ${pc.dim('— terminal (periodic prospec-learn)')}`);
      }
    } else {
      console.log(`  next:    ${pc.cyan(ROUTE_TARGET_SKILLS[change.next])}`);
      // Identity first: it is the one target every host can act on — through its
      // own skill mechanism where it has one, through the fallback file where it
      // does not. The formatter states neither, because it cannot know which host
      // is reading; the entry config's Station Transition Protocol does.
      if (change.nextSkill !== undefined) {
        console.log(
          `  action:  invoke skill ${pc.cyan(sanitizeTerminal(change.nextSkill))}` +
            " — load it the way this host loads skills, before executing station checks",
        );
      }
      if (change.nextSkillPath !== undefined) {
        console.log(
          `  fallback: read ${pc.cyan(sanitizeTerminal(change.nextSkillPath))}` +
            ' when that mechanism is unavailable',
        );
      }
      console.log(`  context: ${CONTEXT_BOUNDARY_LINE}`);
    }
    // The next station's load points, after the action that names that station:
    // an agent regaining context reads the map here instead of re-deriving it.
    // Formatting only — the service decided applicability, this prints it.
    for (const row of change.nextReferenceMap ?? []) {
      const condition = row.conditionHint === undefined ? '' : ` — when ${sanitizeTerminal(row.conditionHint)}`;
      console.log(
        `  read:    ${sanitizeTerminal(row.phase)} → ${pc.cyan(sanitizeTerminal(row.referencePath))}` +
          ` (${sanitizeTerminal(row.purpose)})${condition}`,
      );
    }
    for (const gate of change.blockingGates) {
      console.log(`  gate:    ${sanitizeTerminal(gate)}`);
    }
    // The stable code an automation matches on, ahead of the prose it explains.
    for (const reason of change.reasons) {
      console.log(`  reason:  ${pc.dim(`[${change.code}]`)} ${sanitizeTerminal(reason)}`);
    }
    for (const line of [...(change.escalation ? formatEscalationDecision(change.escalation) : []), ...formatEscalationHistoryLines(change.escalationHistory)]) console.log(`  ${line}`);
    for (const w of change.unresolvedWarnings ?? []) {
      console.log(`  warn:    ${singleLine(`${w.skill}: ${w.warning}`)}`);
    }
  }

  if (report.errors.length > 0) {
    console.log('');
    console.log(pc.red('Unroutable change records:'));
    for (const e of report.errors) {
      console.log(`  ${pc.red('✗')} ${sanitizeTerminal(e.name)} — ${sanitizeTerminal(e.error)}`);
    }
  }
}
