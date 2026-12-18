import pc from 'picocolors';
import type { TestEvidenceReuse } from '../../types/change.js';
import { TEST_GATE_NOT_ADJUDICATED, type TestGateOutcome } from '../../types/station.js';
import { sanitizeTerminal } from './sanitize.js';

export function formatTestEvidenceReuse(reuse: TestEvidenceReuse): string {
  const text = (value: string): string => sanitizeTerminal(value).replace(/[\r\n\t]/g, ' ');
  return `Reused test evidence: attempt ${text(reuse.attempt_id)} · ${text(reuse.date)} · ${text(reuse.command)} · exit ${reuse.exit_code} · ${'excluded_path' in reuse.test_policy ? `excluded ${text(reuse.test_policy.excluded_path)}` : 'full run (Knowledge included)'} — ${text(reuse.reason)}`;
}

/** The line review merge prints when it certified a scoped run (REQ-CLI-067). */
export const SCOPED_TEST_GATE_LINE =
  'tests: scoped run accepted for this review round — a full run is still required for implemented and verify';

export function formatTestGateWarning(testGate: TestGateOutcome | undefined): string | undefined {
  if (testGate?.verdict === 'pass' && testGate.reuse) return formatTestEvidenceReuse(testGate.reuse);
  if (testGate?.verdict === 'pass' && testGate.tier === 'scoped') return `${pc.yellow('●')} ${SCOPED_TEST_GATE_LINE}`;
  if (testGate?.verdict !== 'exempt') return undefined;
  const recorded = testGate.warningRecorded ? 'recorded in quality_log' : 'already recorded';
  return `${pc.yellow('⚠')} ${TEST_GATE_NOT_ADJUDICATED} (${sanitizeTerminal(testGate.exemption ?? '')}): ${sanitizeTerminal(testGate.reason ?? '')} — ${recorded}`;
}
