import { formatPremiseNotice } from './premise-output.js';
import pc from 'picocolors';
import { changeEntry } from '../../types/drift-report.js';
import type { LogLevel } from '../../types/config.js';
import type { ArchiveResult, ArchiveFinalizeResult, ProductSpecDecline } from '../../services/archive.service.js';
import { sanitizeTerminal, singleLine } from './sanitize.js';
import { formatEvidenceScope } from './test-gate-output.js';

function printProductSpecDecline(decline: ProductSpecDecline | null): void {
  if (decline === null) return;
  process.stderr.write(
    `${pc.yellow('!')} product.md Feature Map not synced (${sanitizeTerminal(decline.reason)}) — ${sanitizeTerminal(decline.detail)}\n`,
  );
}

/**
 * Format the ArchiveResult for terminal output.
 *
 * Dry-run: the full planned-mutation list (action, target, detail).
 * Real run: archived changes, synced Feature Specs, affected modules.
 * Skipped / refused / not-found targets are failure-class output: they go to
 * stderr (each sets exit code 1 in the command) and stay visible under
 * --quiet, like handleError output.
 * Pending convergence (REQ-SERVICES-072) is warning-class: the spec body the
 * sync deliberately did NOT replace is work a human still owes, so it goes to
 * stderr too — unswallowable under --quiet — but it never fails the command.
 * A declined product.md sync (REQ-CLI-033) is warning-class for the same reason.
 */
export function formatArchiveOutput(result: ArchiveResult, logLevel: LogLevel): void {
  const { batch } = result;
  const syncFailure = result.syncError ?? batch?.syncError;
  if (syncFailure) process.stderr.write(`Shared sync failed — ${singleLine(syncFailure)}. Inspect shared files before continuing.\n`);
  if (batch) {
    const { total, blocked, stale, syncError } = batch;
    if (logLevel !== 'quiet') console.log(`Archive batch — ${total} total · ${blocked} blocked · ${stale} stale`);
    for (const item of batch.items) {
      const name = singleLine(item.name);
      const failure = changeEntry(result.skippedDetails, item.name);
      if (logLevel !== 'quiet') {
        const changed = item.changed ? ' · changed since preflight' : '';
        console.log(`${item.state} ${name}${changed}${item.stale ? ' · stale evidence' : ''}`);
        for (const req of item.requirements) {
          console.log(`  ${name} → ${singleLine(req.feature || req.source)} → ${singleLine(req.reqId)}`);
        }
        if (item.state === 'ready') console.log('  Confirm the target set before running prospec archive <names...>');
      }
      if (failure) {
        process.stderr.write(`${name} — inspect ${singleLine(failure.operationPath)} (${failure.phase}) before continuing. Do not replay the transfer.\n`);
      }
      if (item.state === 'published' && item.identity) {
        const next = `${name} published — after summary and semantic graduation, run prospec archive finalize ${name} --bundle ${singleLine(item.identity)}`;
        if (failure || syncError || blocked) process.stderr.write(`${next}\n`);
        else if (logLevel !== 'quiet') console.log(next);
      }
    }
    if (blocked) process.stderr.write('Resolve blockers and preview again. Retry only confirmed unpublished changes by name.\n');
  }
  const scopeNote = (name: string, outcome: 'accepted' | 'refused' | 'skipped' | 'missing') => {
    const scope = changeEntry(result.evidenceScopes, name);
    const note = scope ? ` — ${formatEvidenceScope(scope)}` : '';
    const merge = changeEntry(result.mergeDecisions, name);
    if (!merge) return note;
    const decision = (kind: 'review' | 'test') => {
      const { reused, reason } = merge[kind];
      return `  ${kind}: ${reused ? 'reused' : 'not reused'} — ${singleLine(reason)}`;
    };
    const next = {
      accepted: result.dryRun
        ? 'Confirm the target set and keep the same --merged mappings for execution.'
        : 'Complete the summary and semantic graduation before archive finalize.',
      refused: 'Resolve blockers, refresh any stale review or full test evidence and preview again.',
      skipped: 'Inspect publication status before retrying.',
      missing: 'Check the change name before previewing again.',
    };
    if (syncFailure) next.accepted = result.dryRun
      ? 'Resolve the sync failure and preview again.'
      : 'Do not replay the transfer. Inspect the retained bundle and repair shared files before continuing.';
    return [note, `  --merged ${singleLine(name)}=${singleLine(merge.target)} · scope=${singleLine(merge.scope)}`,
      decision('review'), decision('test'), `  ${next[outcome]}`].join('\n');
  };
  for (const item of result.archived) {
    if (logLevel !== 'quiet') {
      for (const line of formatPremiseNotice(item.premise)) console.log(line);
    }
    const note = scopeNote(item.name, 'accepted');
    if (syncFailure && changeEntry(result.mergeDecisions, item.name)) {
      process.stderr.write(`${singleLine(item.name)}${note}\n`);
    } else if (note && logLevel !== 'quiet') console.log(`${sanitizeTerminal(item.name)}${note}`);
  }
  if (logLevel !== 'quiet') {
    if (result.dryRun) {
      console.log(pc.bold('Dry-run — nothing was written. Planned mutations:'));
      if (result.planned.length === 0) {
        console.log(pc.dim('  (none)'));
      }
      for (const p of result.planned) {
        console.log(`  ${pc.cyan(p.action.padEnd(6))} ${sanitizeTerminal(p.target)}`);
        console.log(`         ${pc.dim(sanitizeTerminal(p.detail))}`);
      }
    } else {
      for (const a of result.archived) {
        const summaryNote = a.summaryGenerated ? '' : pc.yellow(' (summary generation failed)');
        console.log(
          `${pc.green('✓')} archived ${sanitizeTerminal(a.name)} → ${sanitizeTerminal(a.archivePath)}${summaryNote}`,
        );
        if (a.archiveIdentity) console.log(`  archiveIdentity: ${sanitizeTerminal(a.archiveIdentity)}`);
      }
      if (result.specFiles.length > 0) {
        console.log(pc.bold('Feature Specs synced:'));
        for (const specFile of result.specFiles) {
          console.log(`  ${sanitizeTerminal(specFile)}`);
        }
      }
      if (result.affectedModules.length > 0) {
        const modules = result.affectedModules.map((m) => sanitizeTerminal(m)).join(', ');
        console.log(`${pc.dim('Affected modules:')} ${modules}`);
      }
    }
  }

  if (result.pendingConvergence.length > 0) {
    const verb = result.dryRun ? 'would keep' : 'kept';
    process.stderr.write(
      `${pc.yellow('!')} ${result.pendingConvergence.length} REQ body/bodies ${verb} their existing text — graduation worklist:\n`,
    );
    for (const p of result.pendingConvergence) {
      process.stderr.write(
        `  ${pc.yellow('·')} ${sanitizeTerminal(p.feature)} ${sanitizeTerminal(p.reqId)} — ${sanitizeTerminal(p.reason)}\n`,
      );
    }
  }

  // Warning-class like the two worklists below it: the run succeeded, but the
  // Feature Map is NOT current and this line is the only thing that says so — a
  // silent non-write reads exactly like a successful sync.
  printProductSpecDecline(result.productSpecDeclined);

  // BLOCKING-class from here down. These two were warnings once: the report
  // printed and the spec was written anyway, so the authored text left the trust
  // zone with a stderr line as its only trace. The spec is now left untouched, and
  // the wording has to say so — a reader who sees "archived" above a yellow line
  // will otherwise assume the write went through (REQ-CLI-032 / REQ-CLI-034).
  if (result.refusedRequirements.length > 0) {
    const verb = result.dryRun ? 'would be refused' : 'refused';
    process.stderr.write(
      `${pc.red('✗')} ${result.refusedRequirements.length} REQ(s) ${verb} — the feature spec was left unchanged:\n`,
    );
    for (const r of result.refusedRequirements) {
      if (r.kind === 'unclosed-fence') {
        process.stderr.write(
          `  ${pc.red('·')} ${sanitizeTerminal(r.feature)} ${sanitizeTerminal(r.reqId)} — ` +
            `unclosed code fence in ${sanitizeTerminal(r.sourcePath)}; close the fence before retrying\n`,
        );
      } else if (r.kind === 'unresolved-feature') {
        process.stderr.write(
          `  ${pc.red('·')} ${sanitizeTerminal(r.feature)} ${sanitizeTerminal(r.reqId)} — ` +
            `its \`**Feature:**\` header does not host this REQ id; the REQ lives in \`${sanitizeTerminal(r.home)}\`\n`,
        );
      } else if (r.kind === 'empty-spec') {
        const ended = r.boundary === null ? 'the entry ends' : `\`${sanitizeTerminal(r.boundary)}\` ends it`;
        process.stderr.write(
          `  ${pc.red('·')} ${sanitizeTerminal(r.feature)} ${sanitizeTerminal(r.reqId)} — ` +
            `its \`**Spec:**\` block holds no content; ${ended} before any text\n`,
        );
      } else {
        process.stderr.write(
          `  ${pc.red('·')} ${sanitizeTerminal(r.feature)} ${sanitizeTerminal(r.reqId)} — ` +
            `\`**${sanitizeTerminal(r.label)}:**\` ends the \`**${sanitizeTerminal(r.block)}:**\` block, swallowing ${r.swallowedCount} line(s) from:\n` +
            `      ${sanitizeTerminal(r.firstSwallowedLine)}\n`,
        );
      }
    }
    process.stderr.write(
      `  fix the source file, routing header or landing block each refusal names — close an unclosed fence in the named source file; for a truncation, inline the labelled section as bullets (a \`**Dropped:**\` declaration does NOT release it); for an empty \`**Spec:**\` block, write the resulting REQ body under the label without its REQ heading; for an unresolved header, route the REQ to the feature that hosts it\n`,
    );
  }

  if (result.droppedBehavior.length > 0) {
    const verb = result.dryRun ? 'would drop' : 'dropped';
    process.stderr.write(
      `${pc.red('✗')} ${result.droppedBehavior.length} REQ body/bodies ${verb} authored behavior that was not declared deliberate — the feature spec was left unchanged:\n`,
    );
    for (const d of result.droppedBehavior) {
      process.stderr.write(
        `  ${pc.red('·')} ${sanitizeTerminal(d.feature)} ${sanitizeTerminal(d.reqId)}:\n`,
      );
      // In full, one per line: a count cannot tell a reader what to restore.
      for (const bullet of d.bullets) {
        process.stderr.write(`      ${sanitizeTerminal(bullet)}\n`);
      }
    }
    process.stderr.write(
      `  restore each bullet into the \`**Spec:**\` block, or list it under \`**Dropped:**\` to record that its exact text is intentionally not carried forward\n`,
    );
  }

  // Informational: the loss happened and was declared, so nothing is held back.
  // Printed anyway — a deliberate removal is still a removal, and the graduation
  // phase confirms it against the merged file.
  if (result.acknowledgedDrops.length > 0) {
    process.stderr.write(
      `${pc.yellow('!')} ${result.acknowledgedDrops.length} REQ body/bodies replaced text the delta-spec declared intentional:\n`,
    );
    for (const d of result.acknowledgedDrops) {
      process.stderr.write(
        `  ${pc.yellow('·')} ${sanitizeTerminal(d.feature)} ${sanitizeTerminal(d.reqId)}:\n`,
      );
      for (const bullet of d.bullets) {
        process.stderr.write(`      ${sanitizeTerminal(bullet)}\n`);
      }
    }
  }

  // A declaration matching nothing means the author is describing a body the spec
  // no longer has — worth saying, not worth blocking on.
  if (result.staleDeclarations.length > 0) {
    process.stderr.write(
      `${pc.yellow('!')} ${result.staleDeclarations.length} stale \`**Dropped:**\` declaration(s) — these bullets were not dropped; the delta-spec may describe an older body:\n`,
    );
    for (const d of result.staleDeclarations) {
      process.stderr.write(
        `  ${pc.yellow('·')} ${sanitizeTerminal(d.feature)} ${sanitizeTerminal(d.reqId)}:\n`,
      );
      for (const bullet of d.bullets) {
        process.stderr.write(`      ${sanitizeTerminal(bullet)}\n`);
      }
    }
  }

  // A spec that took graduation edits but carries no `## Change History` section
  // — in the mother file or any registered slice — had nowhere to record the row.
  // Loud, so the lost provenance is visible; not blocking, because the REQ bodies
  // still landed. The remedy is to restore the section (or register the slice
  // carrying it) and re-run.
  if (result.missingChangeHistory.length > 0) {
    process.stderr.write(
      `${pc.yellow('!')} ${result.missingChangeHistory.length} feature spec(s) have no \`## Change History\` section — the graduation row was NOT recorded; add the section to the mother file or a registered slice and re-run:\n`,
    );
    for (const m of result.missingChangeHistory) {
      process.stderr.write(
        `  ${pc.yellow('·')} ${sanitizeTerminal(m.feature)} (${sanitizeTerminal(m.changeName)}): ${m.reqIds.map((id) => sanitizeTerminal(id)).join(', ')}\n`,
      );
    }
  }

  for (const name of result.skipped) {
    const reason = changeEntry(result.skippedReasons, name) ?? 'archive failed';
    process.stderr.write(
      `${pc.yellow('!')} skipped ${sanitizeTerminal(name)} — ${sanitizeTerminal(reason)}${scopeNote(name, 'skipped')}\n`,
    );
  }
  for (const r of result.refused) {
    process.stderr.write(
      `${pc.red('✗')} refused ${sanitizeTerminal(r.name)} — ${sanitizeTerminal(r.reason)}${scopeNote(r.name, 'refused')}\n`,
    );
  }
  for (const name of result.notFound) {
    process.stderr.write(
      `${pc.red('✗')} not found ${sanitizeTerminal(name)} — no such change under .prospec/changes/; run \`prospec status\` to list in-progress changes${scopeNote(name, 'missing')}\n`,
    );
  }
}

/** Format the post-judgment history, counters and product synchronization. */
export function formatArchiveFinalizeOutput(
  result: ArchiveFinalizeResult,
  logLevel: LogLevel = 'normal',
): void {
  printProductSpecDecline(result.productSpecDeclined);
  // A refused reconciliation goes to stderr and survives --quiet, like the other
  // worklists this command hands a human (pendingConvergence / droppedBehavior).
  // It was written to stdout under the normal-verbosity guard, which meant
  // `finalize --quiet` left a spec's counter untouched and said nothing at all —
  // trading a silent wrong write for a silent non-write. It does not set an exit
  // code: nothing failed, a file was deliberately not rewritten.
  if (result.refusedReconciliations.length > 0) {
    process.stderr.write(
      `${pc.yellow('!')} ${result.refusedReconciliations.length} feature spec(s) left untouched — the recount refused to zero a declared counter:\n`,
    );
    for (const r of result.refusedReconciliations) {
      process.stderr.write(
        `  ${pc.yellow('!')} ${sanitizeTerminal(r.file)}: declares story_count ${r.from.story_count ?? '—'}, req_count ${r.from.req_count ?? '—'} — ${sanitizeTerminal(r.reason)}\n`,
      );
    }
  }

  if (logLevel === 'quiet') return;

  const lines: string[] = [];
  if (result.dryRun) {
    lines.push(`${pc.yellow('●')} dry-run — planned mutations for finalize ${sanitizeTerminal(result.changeName)}:`);
    for (const m of result.planned) {
      lines.push(`  ${pc.dim('→')} ${sanitizeTerminal(m.target)}: ${sanitizeTerminal(m.detail)}`);
    }
  } else {
    lines.push(
      `${pc.green('✓')} Copied finalized summary to ${pc.cyan(sanitizeTerminal(result.historyPath))} (committed spec history)`,
    );
    if (result.reconciled.length > 0) {
      lines.push('Reconciled feature-spec counters:');
      for (const r of result.reconciled) {
        lines.push(
          `  ${pc.green('✓')} ${sanitizeTerminal(r.file)}: story_count ${r.from.story_count ?? '—'} → ${r.to.story_count}, req_count ${r.from.req_count ?? '—'} → ${r.to.req_count}`,
        );
      }
    } else if (result.refusedReconciliations.length === 0) {
      // Suppressed when something was refused: "already consistent" beside a
      // refusal line is two contradicting claims about the same files.
      lines.push(pc.dim('Feature-spec counters already consistent — nothing to reconcile'));
    }
    if (result.productSpecSynced) lines.push(`${pc.green('✓')} Refreshed product.md Feature Map`);
  }
  process.stdout.write(lines.join('\n') + '\n');
}
