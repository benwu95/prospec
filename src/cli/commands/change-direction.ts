import { Option, type Command } from 'commander';
import { PLAN_SIGNOFF_OPTIONS } from '../../types/change.js';
import { COMMAND_HELP_SPECS, renderCommandHelp } from '../../types/cli-help.js';
import type { ChangeDirectionOptions } from '../../services/change-direction.service.js';
import { handleError } from '../formatters/error-output.js';
import type { GlobalOptions } from '../index.js';
import { resolveLogLevel } from '../log-level.js';

export function registerChangeDirectionCommand(program: Command): void {
  const change = program.commands.find(cmd => cmd.name() === 'change');
  if (!change) return;
  change.command('direction')
    .description('Request a plan direction or record the developer’s explicit choice before verification')
    .addHelpText('after', renderCommandHelp(COMMAND_HELP_SPECS['change direction']))
    .addOption(new Option('--request <scope>', 'Scope, assumptions and question').conflicts(['select', 'requestId', 'note']))
    .addOption(new Option('--new-decision', 'Require a new decision on a material change').conflicts('select'))
    .addOption(new Option('--select <option>', 'Record the chosen direction').choices(PLAN_SIGNOFF_OPTIONS))
    .option('--request-id <id>', 'Identifier of the pending request')
    .option('--note <reply>', 'The developer’s explicit answer')
    .option('--change <name>', 'Specify the change name')
    .option('--json', 'Print the request id as JSON')
    .action(async (options: ChangeDirectionOptions & { json?: boolean }) => {
      const global = program.opts<GlobalOptions>();
      try {
        const { execute } = await import('../../services/change-direction.service.js');
        const result = await execute({ ...options, quiet: global.quiet });
        if (options.json) process.stdout.write(JSON.stringify(result) + '\n');
        else if (resolveLogLevel(global) !== 'quiet') console.log(`Request ID: ${result.requestId}`);
      } catch (err) {
        handleError(err, global.verbose ?? false, options.json);
      }
    });
}
