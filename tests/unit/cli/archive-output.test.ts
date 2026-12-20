import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  formatArchiveOutput,
  formatArchiveFinalizeOutput,
} from '../../../src/cli/formatters/archive-output.js';
import type {
  ArchiveResult,
  ArchiveFinalizeResult,
} from '../../../src/services/archive.service.js';

let logSpy: ReturnType<typeof vi.spyOn>;
let stderrSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function stdout(): string {
  return logSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
}

function stderr(): string {
  return stderrSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('');
}

function emptyResult(overrides: Partial<ArchiveResult> = {}): ArchiveResult {
  return {
    archived: [],
    skipped: [],
    skippedReasons: {},
    affectedModules: [],
    specFiles: [],
    dryRun: false,
    planned: [],
    refused: [],
    notFound: [],
    pendingConvergence: [],
    droppedBehavior: [],
    refusedRequirements: [],
    acknowledgedDrops: [],
    staleDeclarations: [],
    missingChangeHistory: [],
    productSpecDeclined: null,
    ...overrides,
  };
}

describe('archive-output', () => {
  it('keeps merge decisions and guidance on the outcome stream with safe single-line values', () => {
    const name = 'x\u0007';
    const decision = {
      target: 'abc\u001b', scope: 'change\u0007',
      review: { reused: true, reason: 'equal\u0007' },
      test: { reused: false, reason: 'missing\nproof' },
    };
    const result = emptyResult({
      dryRun: true,
      archived: [{ name: 'ok', sourcePath: '/p', archivePath: '/a', summaryGenerated: true }],
      refused: [{ name, status: 'verified', reason: 'stale' }],
      mergeDecisions: { [name]: decision, ok: decision },
    });
    formatArchiveOutput(result, 'quiet');
    expect(stdout()).toBe('');
    expect(stderr()).toContain('--merged x=abc');
    expect(stderr()).toContain('scope=change');
    expect(stderr()).toContain('review: reused — equal');
    expect(stderr()).toContain('test: not reused — missing proof');
    expect(stderr()).toContain('full test');
    expect(stderr()).not.toContain('ok=');
    expect(stderr()).not.toContain('\u0007');
    expect(stderr()).not.toContain('\u001b');
    formatArchiveOutput(result, 'normal');
    expect(stdout()).toContain('--merged ok=abc');
    expect(stdout()).toContain('same --merged');
    expect(stdout()).not.toContain('x=abc');
    formatArchiveOutput({ ...result, dryRun: false, refused: [], syncError: 'failure\u0007' }, 'quiet');
    expect(stderr()).toContain('--merged ok=abc');
    expect(stderr()).toContain('failure');
    expect(stderr()).toContain('Do not replay');
    expect(stderr()).not.toContain('\u0007');
  });

  it('attributes the batch worklist and keeps exact recovery steps visible on sync failure', () => {
    const result = emptyResult({ batch: {
      total: 2, blocked: 1, stale: 1, syncError: 'product.md\u0007 error',
      items: [
        { name: 'alpha', state: 'published', identity: '2026-03-02-alpha',
          requirements: [{ feature: 'core', reqId: 'REQ-LIB-001', source: 'delta-spec' }] },
        { name: 'beta', state: 'blocked', stale: true, changed: true, requirements: [] },
      ],
    } });
    formatArchiveOutput(result, 'normal');
    expect(stdout()).toContain('2 total · 1 blocked · 1 stale');
    expect(stdout()).toContain('alpha → core → REQ-LIB-001');
    expect(stdout()).toMatch(/blocked beta.*changed since preflight/);
    stderrSpy.mockClear();
    formatArchiveOutput(result, 'quiet');
    expect(stderr()).toContain('product.md error');
    expect(stderr()).not.toContain('\u0007');
    expect(stderr()).toContain('archive finalize alpha --bundle 2026-03-02-alpha');
    expect(stderr()).toMatch(/summary.*graduation/);
  });

  it('keeps per-target scope on the same stream as the outcome even when quiet', () => {
    const result = emptyResult({
      dryRun: true,
      archived: [{ name: 'preview', sourcePath: '/p', archivePath: '/a', summaryGenerated: true }],
      refused: [{ name: 'refused', status: 'verified', reason: 'stale' }],
      skipped: ['skipped', 'constructor'],
      evidenceScopes: {
        preview: { configured: 'change', review: 'change-inputs-v1', test: 'change-inputs-v1' },
        refused: { configured: 'change', review: 'unsupported', test: 'missing' },
        skipped: { configured: 'change', review: 'missing', test: 'missing' },
      },
    });
    formatArchiveOutput(result, 'quiet');
    expect(stdout()).toBe('');
    expect(stderr()).toMatch(/refused .*configured=change · review=unsupported · test=missing/);
    expect(stderr()).toMatch(/skipped .*configured=change · review=missing · test=missing/);
    expect(stderr()).not.toContain('change-inputs-v1');
    expect(stderr()).toContain('skipped constructor — archive failed');
    formatArchiveOutput(result, 'normal');
    expect(stdout()).toMatch(/preview.*configured=change · review=change-inputs-v1 · test=change-inputs-v1/);
    expect(stdout()).not.toContain('missing');
  });

  it('names and sanitizes the unclosed-fence source with an actionable remedy', () => {
    formatArchiveOutput(emptyResult({ refusedRequirements: [{ kind: 'unclosed-fence', feature: 'demo', reqId: 'REQ-DEMO-002', sourcePath: '/specs/\u001b[31mdemo.md' }] }), 'normal');
    expect(stderr()).toContain('unclosed code fence');
    expect(stderr()).toContain('/specs/[31mdemo.md');
    expect(stderr()).toContain('close the fence');
    expect(stderr()).not.toContain('\u001b');
    expect(stderr()).not.toContain('undefined');
  });

  it('prints the full planned-mutation list on dry-run', () => {
    formatArchiveOutput(
      emptyResult({
        dryRun: true,
        planned: [
          { action: 'move', target: '/p/.prospec/archive/2026-07-29-feat-x', detail: 'move bundle' },
          { action: 'write', target: '/p/prospec/specs/features/alpha.md', detail: 'sync requirements into alpha.md' },
          { action: 'update', target: '/p/.prospec/archive/2026-07-29-feat-x/metadata.yaml', detail: 'set status: archived + archived_at' },
        ],
        archived: [
          { name: 'feat-x', sourcePath: '/p/.prospec/changes/feat-x', archivePath: '/p/.prospec/archive/2026-07-29-feat-x', summaryGenerated: true },
        ],
      }),
      'normal',
    );
    const text = stdout();
    expect(text).toContain('Dry-run — nothing was written');
    expect(text).toContain('move');
    expect(text).toContain('/p/.prospec/archive/2026-07-29-feat-x');
    expect(text).toContain('alpha.md');
    expect(text).toContain('set status: archived + archived_at');
  });

  it('prints archived changes, spec files, and affected modules on a real run', () => {
    formatArchiveOutput(
      emptyResult({
        archived: [
          { name: 'feat-x', sourcePath: '/p/.prospec/changes/feat-x', archivePath: '/p/.prospec/archive/2026-07-29-feat-x', summaryGenerated: true },
        ],
        specFiles: ['/p/prospec/specs/features/alpha.md'],
        affectedModules: ['lib'],
      }),
      'normal',
    );
    const text = stdout();
    expect(text).toContain('archived feat-x');
    expect(text).toContain('Feature Specs synced:');
    expect(text).toContain('alpha.md');
    expect(text).toContain('lib');
  });

  it('flags a failed summary generation on the archived line', () => {
    formatArchiveOutput(
      emptyResult({
        archived: [
          { name: 'feat-x', sourcePath: '/p', archivePath: '/a', summaryGenerated: false },
        ],
      }),
      'normal',
    );
    expect(stdout()).toContain('summary generation failed');
  });

  it('routes skipped, refused, and not-found targets to stderr, even in quiet mode', () => {
    formatArchiveOutput(
      emptyResult({
        skipped: ['feat-x'],
        skippedReasons: { 'feat-x': 'archive destination already exists: /p/.prospec/archive/2026-07-29-feat-x' },
        refused: [{ name: 'feat-y', status: 'tasks', reason: "status is 'tasks' — only 'verified' changes can be archived" }],
        notFound: ['nope'],
      }),
      'quiet',
    );
    expect(logSpy).not.toHaveBeenCalled();
    const err = stderr();
    expect(err).toContain('skipped feat-x');
    expect(err).toContain('archive destination already exists');
    expect(err).toContain('refused feat-y');
    expect(err).toContain("status is 'tasks'");
    expect(err).toContain('not found nope');
    expect(err).toContain('prospec status');
  });

  it('prints the skip reason from skippedReasons, with a generic fallback', () => {
    formatArchiveOutput(
      emptyResult({
        skipped: ['feat-a', 'feat-b'],
        skippedReasons: { 'feat-a': 'archive move failed and was rolled back: EACCES' },
      }),
      'normal',
    );
    const err = stderr();
    expect(err).toContain('skipped feat-a — archive move failed and was rolled back: EACCES');
    expect(err).toContain('skipped feat-b — archive failed');
    expect(stdout()).not.toContain('skipped');
  });

  it('lists the pending-convergence worklist on stderr, even in quiet mode', () => {
    formatArchiveOutput(
      emptyResult({
        archived: [{ name: 'x', sourcePath: '/p', archivePath: '/a', summaryGenerated: true }],
        pendingConvergence: [
          {
            feature: 'sdd-workflow',
            reqId: 'REQ-SERVICES-010',
            reason: 'delta-spec carries no **Spec:** block — the existing body was preserved, converge it by hand',
          },
        ],
      }),
      'quiet',
    );
    expect(logSpy).not.toHaveBeenCalled();
    const err = stderr();
    expect(err).toContain('1 REQ body/bodies kept their existing text');
    expect(err).toContain('sdd-workflow REQ-SERVICES-010');
    expect(err).toContain('no **Spec:** block');
  });

  it('reports a declined product.md sync on stderr, even in quiet mode', () => {
    // Without this line a refusal is indistinguishable from a successful sync —
    // the whole point of refusing instead of appending a duplicate section.
    formatArchiveOutput(
      emptyResult({
        archived: [{ name: 'x', sourcePath: '/p', archivePath: '/a', summaryGenerated: true }],
        productSpecDeclined: {
          reason: 'near-miss-heading',
          detail:
            'product.md has no exact `## Feature Map` heading but carries a near-miss one — `## Feature Map (34 active)` (1 found). Rename it',
        },
      }),
      'quiet',
    );
    expect(logSpy).not.toHaveBeenCalled();
    const err = stderr();
    expect(err).toContain('product.md Feature Map not synced');
    expect(err).toContain('near-miss-heading');
    expect(err).toContain('## Feature Map (34 active)');
  });

  it('prints nothing about product.md when the sync was not declined', () => {
    formatArchiveOutput(
      emptyResult({
        archived: [{ name: 'x', sourcePath: '/p', archivePath: '/a', summaryGenerated: true }],
      }),
      'normal',
    );
    expect(stderr()).not.toContain('Feature Map not synced');
  });

  it('strips control characters out of a decline detail', () => {
    formatArchiveOutput(
      emptyResult({
        archived: [{ name: 'x', sourcePath: '/p', archivePath: '/a', summaryGenerated: true }],
        productSpecDeclined: { reason: 'near-miss-heading', detail: 'head[31ming' },
      }),
      'quiet',
    );
    expect(stderr()).not.toContain('\u001b');
    expect(stderr()).toContain('head[31ming');
  });

  it('lists dropped behavior verbatim, one bullet per line', () => {
    formatArchiveOutput(
      emptyResult({
        archived: [{ name: 'x', sourcePath: '/p', archivePath: '/a', summaryGenerated: true }],
        droppedBehavior: [
          {
            feature: 'sdd-workflow',
            reqId: 'REQ-TEMPLATES-066',
            bullets: [
              '- WHEN rendered, THEN it includes Entry Gate / Reviewer Modes',
              '- WHEN a critical is reported, THEN auto-fix only when existence-verified',
            ],
          },
        ],
      }),
      'quiet',
    );
    const err = stderr();
    expect(err).toContain('1 REQ body/bodies dropped authored behavior');
    expect(err).toContain('sdd-workflow REQ-TEMPLATES-066');
    // verbatim text, not a count — the reader must be able to restore it
    expect(err).toContain('- WHEN rendered, THEN it includes Entry Gate / Reviewer Modes');
    expect(err).toContain('- WHEN a critical is reported, THEN auto-fix only when existence-verified');
  });

  it('prints dropped behavior AFTER the pending-convergence worklist', () => {
    // Ordering is part of the requirement (the reader converges kept bodies
    // first, then confirms what replacements omitted) and was code-position
    // evidence only.
    formatArchiveOutput(
      emptyResult({
        archived: [{ name: 'x', sourcePath: '/p', archivePath: '/a', summaryGenerated: true }],
        pendingConvergence: [
          { feature: 'sdd-workflow', reqId: 'REQ-A-001', reason: 'no **Spec:** block' },
        ],
        droppedBehavior: [
          { feature: 'sdd-workflow', reqId: 'REQ-B-002', bullets: ['- WHEN x, THEN y'] },
        ],
      }),
      'quiet',
    );
    const err = stderr();
    expect(err.indexOf('kept their existing text')).toBeGreaterThanOrEqual(0);
    expect(err.indexOf('dropped authored behavior')).toBeGreaterThan(
      err.indexOf('kept their existing text'),
    );
  });

  it('prints no dropped-behavior section when nothing was dropped', () => {
    formatArchiveOutput(
      emptyResult({
        archived: [{ name: 'x', sourcePath: '/p', archivePath: '/a', summaryGenerated: true }],
      }),
      'quiet',
    );
    expect(stderr()).not.toContain('dropped authored behavior');
  });

  it('lists the same REQs and bullets under dry-run, phrased as a preview', () => {
    formatArchiveOutput(
      emptyResult({
        dryRun: true,
        droppedBehavior: [
          { feature: 'sdd-workflow', reqId: 'REQ-CLI-001', bullets: ['- WHEN x, THEN y'] },
        ],
      }),
      'normal',
    );
    const err = stderr();
    expect(err).toContain('would drop');
    // Asserting the verb alone is a false green: the header prints
    // unconditionally, so a dry run could degrade to a bare count while this
    // passed — the exact "a count cannot tell a reader what to restore" failure
    // the requirement exists to prevent. Pin the payload too.
    expect(err).toContain('sdd-workflow REQ-CLI-001');
    expect(err).toContain('- WHEN x, THEN y');
  });

  it('says "would keep" for the dry-run worklist', () => {
    formatArchiveOutput(
      emptyResult({
        dryRun: true,
        pendingConvergence: [
          { feature: 'ai-knowledge', reqId: 'REQ-KNOW-012', reason: 'no body' },
        ],
      }),
      'normal',
    );
    expect(stderr()).toContain('would keep');
    expect(stderr()).toContain('ai-knowledge REQ-KNOW-012');
  });

  it('prints nothing to stdout in quiet mode', () => {
    formatArchiveOutput(
      emptyResult({
        archived: [{ name: 'x', sourcePath: '/p', archivePath: '/a', summaryGenerated: true }],
      }),
      'quiet',
    );
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('sanitizes control characters out of repo-derived strings', () => {
    formatArchiveOutput(
      emptyResult({
        archived: [
          { name: 'evil\u001b[2Jchange', sourcePath: '/p', archivePath: '/adir', summaryGenerated: true },
        ],
        refused: [{ name: 'bad\u0007name', status: 'tasks', reason: 'reasontext' }],
      }),
      'normal',
    );
    const text = stdout() + stderr();
    expect(text).not.toContain('\u001b');
    expect(text).not.toContain('\u0007');
    expect(text).toContain('evil');
    expect(text).toContain('reasontext');
  });
});

/**
 * A reconciliation the service refused (a declared counter would have been
 * zeroed) is only useful if the operator sees it — otherwise the refusal is as
 * silent as the wrong write it replaced (REQ-CLI-024).
 */
describe('formatArchiveFinalizeOutput — refused reconciliations are visible', () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  function out(): string {
    return stdoutSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('');
  }

  function finalizeResult(overrides: Partial<ArchiveFinalizeResult> = {}): ArchiveFinalizeResult {
    return {
      changeName: 'add-widget',
      archiveDir: '.prospec/archive/2026-08-06-add-widget',
      historyPath: 'prospec/specs/_archived-history/2026-08-06-add-widget.md',
      reconciled: [],
      refusedReconciliations: [],
      productSpecDeclined: null,
      productSpecSynced: false,
      planned: [],
      dryRun: false,
      ...overrides,
    };
  }

  const refusal = {
    file: 'prospec/specs/features/quiz.md',
    from: { story_count: 1, req_count: 10 },
    to: { story_count: 1, req_count: 0 },
    reason: 'req_count would drop to zero',
  };

  it.each(['normal', 'quiet'] as const)('prints finalize product declines on stderr under %s', (level) => {
    formatArchiveFinalizeOutput(finalizeResult({ productSpecDeclined: { reason: 'near-miss-heading', detail: 'Rename evil\u001b[2J heading\u0007.' } }), level);
    expect(stderr()).toContain('product.md Feature Map not synced (near-miss-heading)');
    expect(stderr()).toContain('Rename evil');
    expect(stderr()).not.toContain('\u001b');
    expect(stderr()).not.toContain('\u0007');
    expect(out()).not.toContain('Refreshed product.md');
    if (level === 'quiet') expect(out()).toBe('');
  });

  it('reports a refreshed product map only for a completed sync', () => {
    formatArchiveFinalizeOutput(finalizeResult({ productSpecSynced: true }), 'normal');
    expect(out()).toContain('Refreshed product.md Feature Map');
    stdoutSpy.mockClear();
    formatArchiveFinalizeOutput(finalizeResult({ dryRun: true, productSpecSynced: false }), 'normal');
    expect(out()).not.toContain('Refreshed product.md Feature Map');
  });

  it('routes each refusal to stderr with its declared value and reason', () => {
    formatArchiveFinalizeOutput(finalizeResult({ refusedReconciliations: [refusal] }), 'normal');
    const err = stderr();
    expect(err).toContain('prospec/specs/features/quiz.md');
    expect(err).toContain('10');
    expect(err).toContain('req_count would drop to zero');
    // stdout carries the success narration; the worklist does not hide in it
    expect(out()).not.toMatch(/refus/i);
  });

  // The whole point of a refusal is that the operator learns the counter was left
  // as declared. Printing it under the normal-verbosity guard meant
  // `finalize --quiet` traded a silent wrong write for a silent non-write.
  it('keeps the refusal visible under --quiet, where stdout says nothing at all', () => {
    formatArchiveFinalizeOutput(finalizeResult({ refusedReconciliations: [refusal] }), 'quiet');
    expect(out()).toBe('');
    expect(stderr()).toContain('prospec/specs/features/quiz.md');
    expect(stderr()).toContain('req_count would drop to zero');
  });

  it('says nothing about refusals when there are none', () => {
    formatArchiveFinalizeOutput(finalizeResult(), 'normal');
    expect(stderr()).toBe('');
    expect(out()).not.toMatch(/refus/i);
  });

  // Two contradicting claims about the same files must never print together.
  it('suppresses "already consistent" when a reconciliation was refused', () => {
    formatArchiveFinalizeOutput(finalizeResult({ refusedReconciliations: [refusal] }), 'normal');
    expect(out()).not.toContain('already consistent');
    stdoutSpy.mockClear();
    formatArchiveFinalizeOutput(finalizeResult(), 'normal');
    expect(out()).toContain('already consistent');
  });

  it('sanitizes control characters out of a refusal line', () => {
    formatArchiveFinalizeOutput(
      finalizeResult({
        refusedReconciliations: [
          { ...refusal, file: 'evil\u001b[2Jspec.md', reason: 'bad\u0007reason' },
        ],
      }),
      'normal',
    );
    const err = stderr();
    expect(err).not.toContain('\u001b');
    expect(err).not.toContain('\u0007');
    expect(err).toContain('evil');
    expect(err).toContain('reason');
  });
});

/**
 * Refusals and the declaration worklists (REQ-CLI-032 / REQ-CLI-034).
 *
 * The dropped-behavior report used to be WARNING-class: printed, then the file was
 * written anyway and the exit code stayed 0. It is now the opposite — the file was
 * NOT written, and the output has to say which and why, because a reader who sees
 * "archived" with a warning underneath will reasonably assume the write happened.
 */
describe('formatArchiveOutput — refusals and declarations', () => {
  const refusal = {
    kind: 'truncation' as const,
    feature: 'content-library',
    reqId: 'REQ-CONTENT-LIBRARY-013',
    block: 'Spec',
    label: 'Scenarios',
    firstSwallowedLine: '**Scenarios:**',
    swallowedCount: 4,
  };

  it('prints each refused REQ with the interrupting label and the swallowed line', () => {
    formatArchiveOutput(emptyResult({ refusedRequirements: [refusal] }), 'normal');
    const err = stderr();
    expect(err).toContain('REQ-CONTENT-LIBRARY-013');
    expect(err).toContain('Scenarios');
    expect(err).toContain('**Scenarios:**');
  });

  it('says the spec was NOT written, so a reader cannot mistake it for a warning', () => {
    formatArchiveOutput(emptyResult({ refusedRequirements: [refusal] }), 'normal');
    expect(stderr()).toMatch(/not written|left unchanged|byte-identical/i);
  });

  it('routes free-form text through sanitizeTerminal', () => {
    const withEscape = `**Sce${String.fromCharCode(27)}[31mnarios:**`;
    formatArchiveOutput(emptyResult({ refusedRequirements: [{ ...refusal, firstSwallowedLine: withEscape }] }), 'normal');
    expect(stderr()).not.toContain(String.fromCharCode(27) + '[31m');
  });

  // The remediation used to hardcode `**Spec:**`, which named a block an ADDED
  // entry falling back to Description/Acceptance Criteria does not have.
  it('names the block that was actually cut short, not always `**Spec:**`', () => {
    formatArchiveOutput(
      emptyResult({ refusedRequirements: [{ ...refusal, block: 'Description' }] }),
      'normal',
    );
    expect(stderr()).toContain('`**Description:**` block');
    expect(stderr()).not.toContain('fix the `**Spec:**` block itself');
  });

  // issue #409 — an empty landing block has no interrupting label to name; the
  // author needs the line that ended it (usually a pasted REQ heading).
  const emptySpec = {
    kind: 'empty-spec' as const,
    feature: 'content-library',
    reqId: 'REQ-CONTENT-LIBRARY-014',
    boundary: '#### REQ-CONTENT-LIBRARY-014: Sample',
  };

  it('prints an empty-block refusal with the REQ and the line that ended the block', () => {
    formatArchiveOutput(emptyResult({ refusedRequirements: [emptySpec] }), 'normal');
    const err = stderr();
    expect(err).toContain('REQ-CONTENT-LIBRARY-014');
    expect(err).toContain('`**Spec:**` block holds no content');
    expect(err).toContain('#### REQ-CONTENT-LIBRARY-014: Sample');
    expect(err).not.toContain('swallowing');
  });

  it('says the entry ended when an empty block has no boundary line', () => {
    formatArchiveOutput(emptyResult({ refusedRequirements: [{ ...emptySpec, boundary: null }] }), 'normal');
    expect(stderr()).toContain('the entry ends before any text');
  });

  it('routes an empty-block boundary through sanitizeTerminal', () => {
    const withEscape = `#### REQ-X${String.fromCharCode(27)}[31m: Sample`;
    formatArchiveOutput(emptyResult({ refusedRequirements: [{ ...emptySpec, boundary: withEscape }] }), 'normal');
    expect(stderr()).not.toContain(String.fromCharCode(27) + '[31m');
  });

  it('prints nothing for an empty refusal list', () => {
    formatArchiveOutput(emptyResult(), 'normal');
    expect(stderr()).not.toMatch(/refused/i);
  });

  it('names an acknowledged drop as deliberate rather than as a problem', () => {
    formatArchiveOutput(emptyResult({
        acknowledgedDrops: [{ feature: 'f', reqId: 'REQ-X-001', bullets: ['- WHEN a, THEN b'] }],
      }), 'normal');
    expect(stderr()).toMatch(/deliberate|declared/i);
  });

  it('prints a stale declaration in full', () => {
    formatArchiveOutput(emptyResult({
        staleDeclarations: [
          { feature: 'f', reqId: 'REQ-X-001', bullets: ['- WHEN never existed, THEN nothing'] },
        ],
      }), 'normal');
    expect(stderr()).toMatch(/stale/i);
    expect(stderr()).toContain('- WHEN never existed, THEN nothing');
  });

  it('phrases a dry-run refusal as a preview', () => {
    formatArchiveOutput(emptyResult({ dryRun: true, refusedRequirements: [refusal] }), 'normal');
    expect(stderr()).toMatch(/would/i);
  });

  it('prints the missing-Change-History finding with feature, change, and REQ ids', () => {
    formatArchiveOutput(emptyResult({
        missingChangeHistory: [
          {
            feature: 'sdd-workflow',
            changeName: 'route-change-history-to-host',
            reqIds: ['REQ-SERVICES-018', 'REQ-SERVICES-099'],
          },
        ],
      }), 'normal');
    const text = stderr();
    expect(text).toMatch(/no `?## Change History/i);
    expect(text).toContain('sdd-workflow');
    expect(text).toContain('route-change-history-to-host');
    expect(text).toContain('REQ-SERVICES-018');
    expect(text).toContain('REQ-SERVICES-099');
  });

  it('says nothing about a Change History host when the finding list is empty', () => {
    formatArchiveOutput(emptyResult({
        archived: [{ name: 'x', sourcePath: 's', archivePath: 'a', summaryGenerated: true }],
      }), 'normal');
    expect(stderr()).not.toMatch(/Change History/i);
  });
});

it('prints the exact returned archive identity with sanitized canonical path', () => {
  formatArchiveOutput(emptyResult({ archived: [{ name: 'old', sourcePath: 'local', archivePath: '/main/archive\u0007', archiveIdentity: '2026-10-10-old\u0007', summaryGenerated: true }] }), 'normal');
  expect(stdout()).toContain('archiveIdentity: 2026-10-10-old'); expect(stdout()).toContain('/main/archive'); expect(stdout()).not.toContain('\u0007');
});

it('keeps partial recovery paths visible and sanitized under quiet', () => {
  const details = { phase: 'copying' as const, sourceDir: '/source\u0007', stagingDir: '/stage\u0007', finalDir: '/final\u0007', operationPath: '/journal\u0007' };
  formatArchiveOutput(emptyResult({ skipped: ['old'], skippedReasons: { old: `copying: ${details.sourceDir}, ${details.stagingDir}, ${details.finalDir}, ${details.operationPath}` }, skippedDetails: { old: details } }), 'quiet');
  expect(stdout()).toBe('');
  for (const location of ['/source', '/stage', '/final', '/journal']) expect(stderr()).toContain(location);
  expect(stderr()).toContain('copying'); expect(stderr()).not.toContain('\u0007');
});
