import { afterEach, describe, expect, it, vi } from 'vitest';
import { ABANDON_RESTORE_LINE, formatChangeAbandonOutput } from '../../../src/cli/formatters/change-abandon-output.js';
import type { ChangeAbandonResult } from '../../../src/types/abandon.js';

const BEL = String.fromCharCode(0x07);
const result = {
  changeName: 'old', reason: `Disproved${BEL}`, archiveDir: '/repo/.prospec/abandoned/2026-12-21-old',
  preservationDir: '/repo/.prospec/abandoned/2026-12-21-old/preservation', preservedFileCount: 3,
  projectRoot: '/repo', gitPrefix: '', issue: '#536',
} as unknown as ChangeAbandonResult;

function capture(level?: 'quiet' | 'normal'): string {
  let out = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => { out += String(chunk); return true; });
  formatChangeAbandonOutput(result, level);
  return out;
}

afterEach(() => { vi.restoreAllMocks(); });

describe('formatChangeAbandonOutput (REQ-CLI-061, REQ-TESTS-132)', () => {
  it('discloses the preserved count, the unrestored tree, the human decision and the authorization rule', () => {
    const lines = capture().split('\n');
    const at = (pattern: RegExp) => lines.findIndex((line) => pattern.test(line));
    const count = at(/^Preserved files: 3 \(captured manifest entries/);
    const unrestored = at(/^Work tree was not restored/);
    const decision = at(/^Inspect the preservation data and decide whether to restore the work using version control\.$/);
    const authorization = lines.indexOf(ABANDON_RESTORE_LINE);
    expect([count, unrestored, decision, authorization].every((index) => index >= 0)).toBe(true);
    // The authorization rule sits directly under the decision it qualifies.
    expect([unrestored, decision, authorization]).toEqual([count + 1, count + 2, count + 3]);
  });

  it('states that restoring needs explicit authorization and that a given decision is reused', () => {
    expect(ABANDON_RESTORE_LINE).toMatch(/restor\w+[^.;]*requires the developer's explicit authorization/i);
    expect(ABANDON_RESTORE_LINE).toMatch(/decision the developer already gave is reused/i);
    expect(ABANDON_RESTORE_LINE).not.toMatch(/claude|codex|copilot|antigravity|gemini|subagent/i);
  });

  it('stays silent when quiet and strips control characters otherwise', () => {
    expect(capture('quiet')).toBe('');
    vi.restoreAllMocks();
    expect(capture('normal')).not.toContain(BEL);
  });
});
