import type { Command } from 'commander';
import {
  formatArchiveOutput,
  formatArchiveFinalizeOutput,
} from '../formatters/archive-output.js';
import { handleError } from '../formatters/error-output.js';
import type { GlobalOptions } from '../index.js';
import { resolveLogLevel } from '../log-level.js';
import { collect } from '../parse-options.js';

/**
 * Register the `archive` command.
 *
 * Usage:
 *   prospec archive <name...> [--merged <name>=<full-oid>] [--dry-run]
 *   prospec archive --pending --dry-run
 *
 * Deterministic archive mutations (REQ-CLI-024): move the change bundle to
 * `.prospec/archive/{date}-{name}/`, generate the summary scaffold, sync
 * delta-spec requirements to Feature Specs, and sync product.md's Feature Map +
 * feature-map.yaml. Names are required — the explicit target is the caller's
 * confirmation. `--dry-run` previews every mutation without writing.
 */
export function registerArchiveCommand(program: Command): void {
  const archive = program
    .command('archive')
    .description("Archive verified changes: move to .prospec/archive/, sync Feature Specs, sync product.md's Feature Map + feature-map.yaml")
    .argument('[names...]', 'change name(s) required for archive execution')
    .option('--pending', 'preview all verified changes (requires --dry-run, no names, --merged or --allow-incomplete)')
    .option('--merged <name>=<full-oid>', 'check a named change for evidence reuse at a two-parent merge (repeatable)', collect, [])
    .option('--dry-run', 'compute and print every planned mutation without writing anything')
    .option(
      '--allow-incomplete',
      'exempt the metadata-completeness Entry-Gate condition only (for a pre-schema record); pending escalations and known grades below A still block archive',
    )
    .action(async (names: string[], opts: { pending?: boolean; merged: string[]; dryRun?: boolean; allowIncomplete?: boolean }) => {
      const globalOpts = program.opts<GlobalOptions>();
      const logLevel = resolveLogLevel(globalOpts);

      if (opts.pending ? (!opts.dryRun || names.length || opts.allowIncomplete || opts.merged.length) : !names.length) {
        archive.error('Provide change names or use archive --pending --dry-run without names, --merged or --allow-incomplete');
      }

      try {
        const { execute } = await import('../../services/archive.service.js');
        const result = await execute({
          names,
          merged: opts.merged,
          pending: opts.pending,
          dryRun: opts.dryRun ?? false,
          allowIncomplete: opts.allowIncomplete ?? false,
        });
        formatArchiveOutput(result, logLevel);
        // A spec-loss verdict is an unhonored request too: the caller asked for a
        // sync and one or more feature specs were deliberately left unwritten. It
        // drives the exit code under `--dry-run` as well — the preview's whole job
        // is to answer "would this run be clean?", and a preview that exits 0 on a
        // run that will refuse answers it wrong (REQ-CLI-034).
        const unhonored =
          result.syncError !== undefined || result.batch?.syncError !== undefined ||
          result.refused.length > 0 ||
          result.notFound.length > 0 ||
          result.skipped.length > 0 ||
          result.refusedRequirements.length > 0 ||
          result.droppedBehavior.length > 0;
        if (unhonored) {
          process.exitCode = 1;
        }
      } catch (err) {
        handleError(err, globalOpts.verbose ?? false);
      }
    });

  // The POST-JUDGMENT step: runs after the skill overwrote summary.md and
  // graduated the REQs; `prospec archive <name>` itself runs before them.
  archive
    .command('finalize')
    .description('Post-judgment archive step: copy the finalized summary into spec history, reconcile feature-spec counters and refresh the product.md Feature Map')
    .argument('<name>', 'archived change name')
    .option('--bundle <identity>', 'Exact archiveIdentity returned by archive; must belong to this source project')
    .option('--dry-run', 'compute and print the planned mutations without writing anything')
    // `--dry-run` is declared on BOTH `archive` and `archive finalize`, and
    // commander binds such a flag to the PARENT — the subcommand's own `opts`
    // arrives empty, so reading it would silently write on a dry run.
    // `optsWithGlobals()` sees the value wherever it landed.
    .action(async function (this: Command, name: string) {
      const globalOpts = program.opts<GlobalOptions>();
      const logLevel = resolveLogLevel(globalOpts);
      const { dryRun, bundle, pending, merged } = this.optsWithGlobals<{ dryRun?: boolean; bundle?: string; pending?: boolean; merged: string[] }>();
      if (pending) this.error('archive finalize does not accept --pending');
      if (merged.length) this.error('archive finalize does not accept --merged');
      try {
        const { executeFinalize } = await import('../../services/archive.service.js');
        const result = await executeFinalize({ name, bundle, dryRun: dryRun ?? false });
        formatArchiveFinalizeOutput(result, logLevel);
      } catch (err) {
        handleError(err, globalOpts.verbose ?? false);
      }
    });
}
