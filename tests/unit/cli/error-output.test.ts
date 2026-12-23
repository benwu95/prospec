import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  formatProspecError,
  formatGenericError,
  handleError,
} from '../../../src/cli/formatters/error-output.js';
import { ProspecError, ConfigNotFound, TestGateError, HistoryError } from '../../../src/types/errors.js';

// BEL (0x07) is a C0 control char picocolors never emits (it only uses ESC for
// color), so asserting "no BEL in output" proves injected control bytes were
// stripped without being confused by terminal-color escape sequences.
const BEL = String.fromCharCode(0x07);

function captureStderr(fn: () => void): string {
  const writes: string[] = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
    writes.push(String(chunk));
    return true;
  });
  fn();
  return writes.join('');
}

beforeEach(() => {
  process.exitCode = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
});

describe('formatProspecError', () => {
  it('includes the sanitized typed code alongside its message and suggestion', () => {
    const err = new ProspecError(`bad${BEL} message`, `PROBE${BEL}_CODE`, 'retry');
    const out = captureStderr(() => formatProspecError(err));

    expect(out).toBe('✗ [PROBE_CODE] bad message\n  → retry\n');
    expect(process.exitCode).toBe(1);
  });

  it('writes the error message and suggestion to stderr', () => {
    const err = new ConfigNotFound('/repo/.prospec.yaml');
    const out = captureStderr(() => formatProspecError(err));

    expect(out).toContain('Config file not found: /repo/.prospec.yaml');
    expect(out).toContain('prospec init');
  });

  it('sets process.exitCode to 1', () => {
    const err = new ConfigNotFound();
    captureStderr(() => formatProspecError(err));

    expect(process.exitCode).toBe(1);
  });

  it('emits the suggestion line with the → marker and an intact backtick command token', () => {
    // NO_COLOR is forced on in vitest.config, so pc.cyan is identity and the
    // highlightCommands ANSI wrap is unobservable. What IS observable on this
    // path is the suggestion line's shape: the two-space indent + dim "→" marker
    // produced by formatProspecError (source line 25) and the backtick command
    // token reconstructed intact by highlightCommands' regex replace
    // (/`([^`]+)`/g -> `${cmd}`). Pinning the whole line fails if the marker,
    // indent, or backtick round-trip regresses (e.g. a replace callback that
    // drops a backtick or mangles the captured command).
    const err = new ConfigNotFound();
    const out = captureStderr(() => formatProspecError(err));

    expect(out).toContain('  → Run `prospec init` first to initialize the project');
  });

  it('leaves suggestions without backticks untouched (no command highlight)', () => {
    // ProspecError base with a plain suggestion exercises highlightCommands'
    // no-match path: the text passes through with no added backticks.
    const err = new ProspecError('boom', 'BOOM', 'just retry the operation');
    const out = captureStderr(() => formatProspecError(err));

    expect(out).toContain('just retry the operation');
    expect(out).not.toContain('`');
  });

  it('strips control characters from message and suggestion', () => {
    const err = new ProspecError(`bad${BEL} msg`, 'X', `do ${BEL}this`);
    const out = captureStderr(() => formatProspecError(err));

    expect(out.includes(BEL)).toBe(false);
    expect(out).toContain('bad msg');
    expect(out).toContain('do this');
  });
});

describe('formatGenericError', () => {
  it('writes a generic banner and the Error name + message for Error instances', () => {
    const err = new Error('something broke');
    const out = captureStderr(() => formatGenericError(err));

    expect(out).toContain('An unexpected error occurred');
    expect(out).toContain('Error');
    expect(out).toContain('something broke');
  });

  it('sets process.exitCode to 1', () => {
    captureStderr(() => formatGenericError(new Error('x')));

    expect(process.exitCode).toBe(1);
  });

  it('omits the stack trace when verbose is false (default arg)', () => {
    const err = new Error('no stack shown');
    err.stack = 'Error: no stack shown\n    at someFrame (file.js:1:1)';
    const out = captureStderr(() => formatGenericError(err));

    expect(out).toContain('no stack shown');
    expect(out).not.toContain('someFrame');
  });

  it('appends the stack trace (skipping the first line) when verbose is true', () => {
    const err = new Error('with stack');
    // Use a stack header token ("BoomHeader: stk") distinct from both the
    // message ("with stack") and the frames, so the negative assertion isolates
    // the header-drop: stackLines = stack.split('\n').slice(1)... (source L45-47)
    // removes the header line. Without the slice the header would survive.
    err.stack =
      'BoomHeader: stk\n    at frameOne (a.js:1:1)\n    at frameTwo (b.js:2:2)';
    const out = captureStderr(() => formatGenericError(err, true));

    // Frames remain ...
    expect(out).toContain('frameOne (a.js:1:1)');
    expect(out).toContain('frameTwo (b.js:2:2)');
    // ... but the sliced-off header line is gone. Fails if slice(1) regresses
    // to slice(0) / no-slice and the header leaks into the appended block.
    expect(out).not.toContain('BoomHeader: stk');
  });

  it('does not append a stack section when verbose is true but stack is absent', () => {
    const err = new Error('stackless');
    err.stack = undefined;
    const out = captureStderr(() => formatGenericError(err, true));

    expect(out).toContain('stackless');
    // No trailing "    at ..." frames since there was no stack to print.
    expect(out).not.toContain('    at ');
  });

  it('stringifies non-Error values into the output', () => {
    const out = captureStderr(() => formatGenericError('a raw string failure'));

    expect(out).toContain('An unexpected error occurred');
    expect(out).toContain('a raw string failure');
  });

  it('does not print a stack for non-Error values even when verbose is true', () => {
    const out = captureStderr(() => formatGenericError({ weird: 1 }, true));

    // Object goes through String() in the else branch — no stack frames emitted.
    expect(out).toContain('[object Object]');
    expect(out).not.toContain('    at ');
  });
});

describe('handleError', () => {
  it('retains the typed JSON error structure without human formatting', () => {
    const err = new ProspecError(`bad${BEL} message`, 'PROBE_CODE', 'retry');
    const out = captureStderr(() => handleError(err, false, true));
    expect(JSON.parse(out)).toEqual({ error: {
      code: 'PROBE_CODE', message: `bad${BEL} message`, suggestion: 'retry',
    } });
    expect(out.trim().split('\n')).toHaveLength(1);
    expect(process.exitCode).toBe(1);
  });

  it('dispatches ProspecError instances to the Prospec formatter', () => {
    const err = new ConfigNotFound('/x/.prospec.yaml');
    const out = captureStderr(() => handleError(err));

    // Prospec path emits the suggestion line (the → marker text); generic path never would.
    expect(out).toContain('Config file not found: /x/.prospec.yaml');
    expect(out).toContain('prospec init');
    expect(out).not.toContain('An unexpected error occurred');
  });

  it('dispatches non-Prospec errors to the generic formatter', () => {
    const err = new Error('plain error');
    const out = captureStderr(() => handleError(err));

    expect(out).toContain('An unexpected error occurred');
    expect(out).toContain('plain error');
  });

  it('forwards the verbose flag to the generic formatter', () => {
    const err = new Error('verbose dispatch');
    err.stack =
      'Error: verbose dispatch\n    at dispatchedFrame (d.js:3:3)';
    const out = captureStderr(() => handleError(err, true));

    expect(out).toContain('dispatchedFrame (d.js:3:3)');
  });

  it('does not print a stack for a verbose generic dispatch when stack is absent', () => {
    // Exercises handleError default/false-equivalent stack handling: verbose true
    // is forwarded, but the absent stack means no frames are appended.
    const err = new Error('no frames');
    err.stack = undefined;
    const out = captureStderr(() => handleError(err, true));

    expect(out).toContain('no frames');
    expect(out).not.toContain('    at ');
  });
});

describe('TestGateError output (REQ-CLI-043, REQ-SERVICES-103)', () => {
  it('prints the actual reason and the target-scoped remediation, exit code 1', () => {
    const err = new TestGateError({ changeName: 'feat-x', entrance: 'implemented', reason: 'no test run recorded for change "feat-x"' });
    const out = captureStderr(() => handleError(err));
    expect(process.exitCode).toBe(1);
    expect(out).toContain('implemented refused for feat-x: no test run recorded');
    expect(out).toContain('prospec check --record-tests --change feat-x');
    expect(out).not.toContain('ESCALATE_TO_HUMAN');
  });

  it('prints ESCALATE_TO_HUMAN, the trigger and count/threshold when the test breaker tripped', () => {
    const err = new TestGateError({
      changeName: 'feat-x',
      entrance: 'review merge',
      reason: 'failing test attempt for change "feat-x" — exited 1',
      circuitBreaker: {
        tripped: true,
        reviewRounds: 1,
        oscillatingSignatures: [],
        escalationReport: {
          type: 'persistent_test_failure',
          message: `Review merge observed 3 consecutive failed test attempts (threshold 3).${BEL}`,
          diagnostics: { count: 3, threshold: 3, attemptIds: ['a', 'b', 'c'] },
          tradeoffOptions: ['ESCALATE_TO_HUMAN: stop automated review retries'],
        },
      },
    });
    const out = captureStderr(() => handleError(err));
    expect(process.exitCode).toBe(1);
    expect(out).toContain('ESCALATE_TO_HUMAN');
    expect(out).toContain('persistent_test_failure');
    expect(out).toMatch(/3\s*\/\s*3/);
    expect(out).toContain('prospec check --record-tests --change feat-x');
    expect(out.includes(BEL)).toBe(false);
  });

  it('discloses the warning-only partial outcome after a persisted exemption WARN', () => {
    const err = new TestGateError({ changeName: 'feat-x', entrance: 'review merge', reason: 'review.md changed', warningRecorded: true });
    const out = captureStderr(() => handleError(err));
    expect(out).toContain('warning was recorded');
    expect(out).toContain('merge was not completed');
  });

  it('strips control characters from the file-derived reason', () => {
    const err = new TestGateError({ changeName: 'feat-x', entrance: 'implemented', reason: `bad${BEL}reason` });
    const out = captureStderr(() => handleError(err));
    expect(out.includes(BEL)).toBe(false);
    expect(out).toContain('badreason');
  });
});

describe('structured escalation refusals', () => {
  it('uses the same decision in terminal and JSON, retaining partial outcome and cause', async () => {
    const { EscalationError } = await import('../../../src/types/errors.js');
    const { escalationFailureDetails, reduceEscalationHistory } = await import('../../../src/lib/escalation.js');
    const history = reduceEscalationHistory(['e1', 'e2'].map(event_id => ({ skill: 'prospec-escalation', result: 'WARN', escalation: { kind: 'trigger' as const, station: 'prospec-review' as const, event_id, trigger: 'oscillation' as const } })), 3);
    const details = escalationFailureDetails(history, 'prospec-review', 'persistent_test_failure', { artifact_persisted: true });
    const error = new EscalationError(`disk${BEL} full`, 'Inspect the current event', details, new Error('original I/O cause'));
    const text = captureStderr(() => handleError(error));
    expect(text).toContain('re-scope (recommended)');
    expect(text).toContain('artifact_persisted=true');
    expect(text).toContain('persisted=false');
    expect(text).not.toContain(BEL);
    const json = JSON.parse(captureStderr(() => handleError(error, false, true)));
    expect(json.error.escalation).toEqual(details);
    expect(json.error.cause).toBe('original I/O cause');
    expect(process.exitCode).toBe(1);
  });
});

it('retains HistoryError partial details in JSON and sanitizes human output', () => {
  const details = { phase: 'published' as const, sourceDir: 'source\u0007', stagingDir: 'stage', finalDir: 'final', operationPath: 'operation' };
  const error = new HistoryError('disk full', details);
  const json = captureStderr(() => handleError(error, false, true));
  expect(JSON.parse(json).error).toMatchObject({ code: 'HISTORY_INCOMPLETE', details });
  const human = captureStderr(() => handleError(error));
  expect(human).toContain('operationPath'); expect(human).not.toContain('\u0007'); expect(process.exitCode).toBe(1);
});

describe('escalation rule lines (REQ-CLI-070)', () => {
  const decisionOf = async () => {
    const { escalationFailureDetails, reduceEscalationHistory } = await import('../../../src/lib/escalation.js');
    const history = reduceEscalationHistory(['e1', 'e2'].map(event_id => ({ skill: 'prospec-escalation', result: 'WARN', escalation: { kind: 'trigger' as const, station: 'prospec-review' as const, event_id, trigger: 'oscillation' as const } })), 3);
    return escalationFailureDetails(history, 'prospec-review', 'persistent_test_failure', { artifact_persisted: true });
  };

  it('appends the fixed rule lines after the exits, and only there', async () => {
    const { formatEscalationDecision, ESCALATION_RULE_LINES } = await import('../../../src/cli/formatters/error-output.js');
    const { decision } = await decisionOf();
    const lines = formatEscalationDecision(decision!);
    expect(lines).toHaveLength(1 + decision!.exits.length + ESCALATION_RULE_LINES.length);
    expect(lines.slice(1, 1 + decision!.exits.length).every((line) => line.startsWith('  • '))).toBe(true);
    expect(lines.slice(-ESCALATION_RULE_LINES.length)).toEqual([...ESCALATION_RULE_LINES]);
  });

  it('states each handling rule the exits do not', async () => {
    const { ESCALATION_RULE_LINES } = await import('../../../src/cli/formatters/error-output.js');
    const { BREAK_GLASS_PREFIX } = await import('../../../src/types/status.js');
    const text = ESCALATION_RULE_LINES.join('\n');
    expect(ESCALATION_RULE_LINES.length).toBeGreaterThan(0);
    expect(text).toMatch(/present this block to the developer and stop/i);
    expect(text).toMatch(/observ\w+[^.;]*report warning[^.;]*grants? no attempt/i);
    expect(text).toContain(BREAK_GLASS_PREFIX);
    expect(text).toMatch(/replay\w*[^.;]*consumes no grant/i);
    expect(text).toMatch(/resolv\w+[^.;]*expires[^.;]*unused grants/i);
    // Host-neutral: no host command, harness tool or model name.
    expect(text).not.toMatch(/claude|codex|copilot|antigravity|gemini|anthropic|openai|gpt|subagent|slash command|\/prospec-/i);
  });

  it('prints the rule lines with an error that carries a decision, and JSON carries the same rules', async () => {
    const { EscalationError } = await import('../../../src/types/errors.js');
    const { ESCALATION_RULE_LINES } = await import('../../../src/cli/formatters/error-output.js');
    const details = await decisionOf();
    const error = new EscalationError('refused', 'Inspect the current event', details);
    const text = captureStderr(() => handleError(error));
    for (const line of ESCALATION_RULE_LINES) expect(text).toContain(`${line}\n`);
    const raw = captureStderr(() => handleError(error, false, true));
    expect(JSON.parse(raw).error.escalation.decision.handling_rules).toEqual(ESCALATION_RULE_LINES.map(line => line.trim()));
  });

  const grantedHistory = async () => {
    const { reduceEscalationHistory } = await import('../../../src/lib/escalation.js');
    return reduceEscalationHistory([
      { skill: 'prospec-escalation', result: 'WARN', escalation: { kind: 'trigger' as const, station: 'prospec-plan' as const, event_id: 'e1', trigger: 'station_retry_limit_exceeded' as const } },
      { skill: 'prospec-escalation', result: 'WARN', escalation: { kind: 'override' as const, station: 'prospec-plan' as const, event_id: 'e1', grant_id: 'g1', reason: 'inspect one attempt' } },
    ], 3);
  };

  it('replaces the stop rule while a grant for the pending event is available', async () => {
    const { pendingEscalationDecision, reduceEscalationHistory } = await import('../../../src/lib/escalation.js');
    const { formatEscalationDecision } = await import('../../../src/cli/formatters/error-output.js');
    const { ESCALATION_GRANT_RULES, ESCALATION_GRANTED_RULE, ESCALATION_STOP_RULE } = await import('../../../src/types/cascade.js');
    const granted = pendingEscalationDecision(await grantedHistory())!;
    expect(granted.handling_rules).toEqual([ESCALATION_GRANTED_RULE, ...ESCALATION_GRANT_RULES]);
    const text = formatEscalationDecision(granted).join('\n');
    expect(text).toContain(`  ${ESCALATION_GRANTED_RULE}`);
    expect(text).not.toContain(ESCALATION_STOP_RULE);
    expect(ESCALATION_GRANTED_RULE).toMatch(/authorizes one new attempt/);
    expect(ESCALATION_GRANTED_RULE).not.toMatch(/claude|codex|copilot|antigravity|gemini|anthropic|openai|gpt|subagent|slash command|\/prospec-/i);
    // Without a grant the same pending event still says stop.
    const pendingOnly = reduceEscalationHistory([{ skill: 'prospec-escalation', result: 'WARN', escalation: { kind: 'trigger' as const, station: 'prospec-plan' as const, event_id: 'e1', trigger: 'station_retry_limit_exceeded' as const } }], 3);
    expect(pendingEscalationDecision(pendingOnly)!.handling_rules[0]).toBe(ESCALATION_STOP_RULE);
    expect(pendingEscalationDecision(reduceEscalationHistory([], 3))).toBeUndefined();
  });

  it('prints no rule lines for an escalation that carries no decision object', async () => {
    const { ESCALATION_RULE_LINES } = await import('../../../src/cli/formatters/error-output.js');
    const err = new TestGateError({
      changeName: 'feat-x', entrance: 'review merge', reason: 'failing test attempt',
      circuitBreaker: { tripped: true, reviewRounds: 1, oscillatingSignatures: [], escalationReport: {
        type: 'persistent_test_failure', message: 'three failed attempts',
        diagnostics: { count: 3, threshold: 3 }, tradeoffOptions: ['ESCALATE_TO_HUMAN: stop automated review retries'],
      } },
    });
    const out = captureStderr(() => handleError(err));
    expect(out).toContain('ESCALATE_TO_HUMAN');
    for (const line of ESCALATION_RULE_LINES) expect(out).not.toContain(line);
  });

  it('every decision-printing surface delegates to the one formatter', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const dir = path.resolve(__dirname, '../../../src/cli/formatters');
    const { ESCALATION_RULE_LINES } = await import('../../../src/cli/formatters/error-output.js');
    for (const file of ['status-output.ts', 'change-log-output.ts', 'verify-record-output.ts', 'review-merge-output.ts']) {
      const source = fs.readFileSync(path.join(dir, file), 'utf-8');
      expect(source, file).toMatch(/formatEscalationDecision\(/);
      for (const line of ESCALATION_RULE_LINES) expect(source, file).not.toContain(line.trim());
    }
  });
});

describe('abandon failure line (REQ-CLI-061)', () => {
  const abandonDetails = { phase: 'publishing' as const, sourceDir: 'source', archiveDir: 'dest', preservationDir: 'keep',
    moved: [], pending: ['proposal.md'], sourceEntries: ['proposal.md'], archiveEntries: null };

  it('follows an AbandonError and states that nothing unlocks automatically', async () => {
    const { AbandonError } = await import('../../../src/types/errors.js');
    const { ABANDON_FAILURE_LINE } = await import('../../../src/cli/formatters/error-output.js');
    expect(ABANDON_FAILURE_LINE).toMatch(/inspect the reported paths before/i);
    expect(ABANDON_FAILURE_LINE).toMatch(/nothing is unlocked automatically/i);
    const out = captureStderr(() => handleError(new AbandonError(abandonDetails, new Error('disk full'))));
    expect(out.endsWith(`${ABANDON_FAILURE_LINE}\n`)).toBe(true);
    expect(out).toContain('phase: "publishing"');
    expect(process.exitCode).toBe(1);
  });

  it('is absent from a HistoryError and from JSON output', async () => {
    const { AbandonError } = await import('../../../src/types/errors.js');
    const { ABANDON_FAILURE_LINE } = await import('../../../src/cli/formatters/error-output.js');
    const history = new HistoryError('disk full', { phase: 'published', sourceDir: 's', stagingDir: 'g', finalDir: 'f', operationPath: 'o' });
    expect(captureStderr(() => handleError(history))).not.toContain(ABANDON_FAILURE_LINE);
    const json = captureStderr(() => handleError(new AbandonError(abandonDetails, new Error('disk full')), false, true));
    expect(json).not.toContain(ABANDON_FAILURE_LINE);
  });
});
