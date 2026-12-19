import type { Command } from 'commander';
import { formatReviewMergeOutput } from '../formatters/review-merge-output.js';
import { handleError } from '../formatters/error-output.js';
import type { GlobalOptions } from '../index.js';
import { resolveLogLevel } from '../log-level.js';
import { parseIntOption, parseBoundedInt, parseRatio } from '../parse-options.js';
import { REVIEW_ROUNDS_MIN, REVIEW_ROUNDS_MAX } from '../../types/cascade.js';
import { COMMAND_HELP_SPECS, renderCommandHelp } from '../../types/cli-help.js';

/**
 * Register the `review` command group with the `merge` subcommand.
 *
 * Usage:
 *   prospec review merge --findings <round.json> [--change <name>]
 */
export function registerReviewCommand(program: Command): void {
  const review = program.command('review').description('Adversarial-review bookkeeping');

  review
    .command('merge')
    .description('Merge one review round\'s findings into the cumulative review.md table')
    .addHelpText('after', renderCommandHelp(COMMAND_HELP_SPECS['review merge']))
    .requiredOption('--findings <file>', "Path to the round's findings JSON array")
    .option('--focus <file>', 'Local follow-up declaration JSON after the required full rounds (default: full)')
    .option('--json', 'Emit the merge result as JSON; refusals go to stderr with exit status 1')
    .option('--change <name>', 'Specify the change name')
    .option('--round <number>', `Current or next in-loop round (no recorded round: ${REVIEW_ROUNDS_MIN}-${REVIEW_ROUNDS_MAX}, certified re-entry: ${REVIEW_ROUNDS_MIN} only). Omit to rerun the recorded round until "prospec change log" closes it, then advance.`, parseIntOption('round', REVIEW_ROUNDS_MIN))
    .option('--max-fix-induced-ratio <ratio>', 'Maximum fix-induced ratio threshold (0.0-1.0)', parseRatio('max-fix-induced-ratio'))
    .option('--max-rounds <number>', `In-loop round threshold for unresolved criticals or majors (${REVIEW_ROUNDS_MIN}-${REVIEW_ROUNDS_MAX})`, parseBoundedInt('max-rounds', REVIEW_ROUNDS_MIN, REVIEW_ROUNDS_MAX))
    .option('--max-flips <number>', 'Maximum oscillation flips before tripping', parseIntOption('max-flips', 1))
    .option('--lenses <list>', 'Comma-separated list of lenses invoked this round', (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean))
    .action(
      async (options: {
        json?: boolean;
        findings: string;
        focus?: string;
        change?: string;
        round?: number;
        maxFixInducedRatio?: number;
        maxRounds?: number;
        maxFlips?: number;
        lenses?: string[];
      }) => {
        const globalOpts = program.opts<GlobalOptions>();
        const logLevel = resolveLogLevel(globalOpts);
        try {
          const { execute } = await import('../../services/review-merge.service.js');
          const result = await execute({
            change: options.change,
            quiet: globalOpts.quiet,
            findingsPath: options.findings,
            focusPath: options.focus,
            round: options.round,
            maxFixInducedRatio: options.maxFixInducedRatio,
            maxRounds: options.maxRounds,
            maxFlips: options.maxFlips,
            lenses: options.lenses,
          });
          if (options.json) process.stdout.write(JSON.stringify(result) + '\n');
          else formatReviewMergeOutput(result, logLevel);
        } catch (err) {
          handleError(err, globalOpts.verbose ?? false, options.json);
        }
      },
    );
}

