import pc from 'picocolors';
import type { LogLevel } from '../../types/config.js';
import type { ChangeStoryResult } from '../../services/change-story.service.js';
import type { ChangeAcceptanceResult } from '../../services/change-acceptance.service.js';
import { sanitizeTerminal } from './sanitize.js';

/**
 * Format the ChangeStoryResult for terminal output with proper styling.
 *
 * Output structure:
 * 1. Created files list (✓ green checkmarks)
 * 2. Related modules (if matched)
 * 3. Next steps suggestion
 */
export function formatChangeStoryOutput(
  result: ChangeStoryResult,
  logLevel: LogLevel = 'normal',
): void {
  if (logLevel === 'quiet') return;

  const lines: string[] = [];

  // 1. Created files — worded by what actually happened: `createdFiles` lists
  // the change's artifacts, and under a dry run none of them are on disk.
  const verb = result.dryRun ? 'Would create' : 'Created';
  for (const file of result.createdFiles) {
    lines.push(`${pc.green('✓')} ${verb} ${sanitizeTerminal(file)}`);
  }

  // 2. Description (if provided)
  if (result.description) {
    lines.push('');
    lines.push(`Description: ${pc.cyan(sanitizeTerminal(result.description))}`);
  }

  // 3. Related modules (if matched)
  if (result.relatedModules.length > 0) {
    lines.push('');
    lines.push('Related modules:');
    for (const mod of result.relatedModules) {
      lines.push(`  ${pc.green('●')} ${sanitizeTerminal(mod.name)} — ${pc.dim(sanitizeTerminal(mod.description))}`);
    }
  }

  if (result.priorAttempts?.length) {
    lines.push('', 'Previous abandoned attempts:');
    for (const attempt of result.priorAttempts) lines.push(`  ${sanitizeTerminal(attempt.archive)}: ${sanitizeTerminal(attempt.reason)}`);
    lines.push('Complete Premise.retry_difference with the new evidence or approach before advancing (all scales).');
  }

  // 4. Next steps
  lines.push('');
  if (result.fromBackfillDraft) {
    lines.push(`${pc.dim('→')} Run prospec status and follow its gates to complete prospec-promote-backfill`);
  } else {
    lines.push(
      `${pc.dim('→')} Edit ${pc.cyan(`\`.prospec/changes/${sanitizeTerminal(result.changeName)}/proposal.md\``)} to fill in your User Story`,
    );
    lines.push(
      `${pc.dim('→')} Then run ${pc.cyan('`prospec change plan`')} to generate the implementation plan`,
    );
  }

  process.stdout.write(lines.join('\n') + '\n');
}

/**
 * Format the ChangeAcceptanceResult for terminal output.
 */
export function formatChangeAcceptanceOutput(
  result: ChangeAcceptanceResult,
  logLevel: LogLevel = 'normal',
): void {
  if (logLevel === 'quiet') return;

  const header = result.noop
    ? `Acceptance scenarios unchanged (revision ${result.revision}, no-op)`
    : result.mode === 'amend'
      ? `Amended acceptance scenarios (revision ${result.revision})`
      : `Frozen acceptance scenarios (revision ${result.revision})`;

  const lines: string[] = [
    `${pc.green('✓')} ${header}`,
    `Change:          ${sanitizeTerminal(result.changeName)}`,
    `Digest:          ${sanitizeTerminal(result.digest)}`,
    `Origin:          ${sanitizeTerminal(result.origin)}`,
    `Captured status: ${sanitizeTerminal(result.capturedStatus)}`,
    `Scenarios count: ${result.scenariosCount}`,
  ];

  process.stdout.write(lines.join('\n') + '\n');
}
