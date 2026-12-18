import pc from 'picocolors';
import { CHANGE_EVIDENCE_SCOPE, type TestEvidenceReuse } from '../../types/change.js';
import { evidenceScopeLabel, type EvidenceScope } from '../../types/evidence-scope.js';
import { TEST_GATE_NOT_ADJUDICATED, type TestGateOutcome } from '../../types/station.js';
import { sanitizeTerminal } from './sanitize.js';

const text = (value: string): string => sanitizeTerminal(value).replace(/[\r\n\t]/g, ' ');

export function formatEvidenceScope(scope: EvidenceScope): string {
  return `Evidence scope: ${text(evidenceScopeLabel(scope))}`;
}

export function formatTestEvidenceReuse(reuse: TestEvidenceReuse): string {
  const policy = 'reuse' in reuse.test_policy
    ? 'full run (Knowledge included)'
    : reuse.test_policy.version === 1
      ? `excluded ${text(reuse.test_policy.excluded_path)}`
      : `${CHANGE_EVIDENCE_SCOPE} ${text(reuse.test_policy.scope_digest)}`;
  return `Reused test evidence: attempt ${text(reuse.attempt_id)} · ${text(reuse.date)} · ${text(reuse.command)} · exit ${reuse.exit_code} · ${policy} — ${text(reuse.reason)}`;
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
