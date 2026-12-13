interface Failure {
  failureMessages: string[];
}

// A failed test can be a broken fixture. Count only the selected mutation's observed effect.
function witness(group: 'existing' | 'generated', mutation: string, message: string) {
  const [first, second] = message.split('\n', 2);
  if (group === 'generated' && !first?.match(/^Error: \{.*"operations":\["\w+"/)) return false;
  const assertion = group === 'generated' ? second : first;
  if (!assertion?.startsWith('AssertionError:')) return false;
  switch (mutation) {
    case 'grading': return /expected 'A' to be 'C'|grade: 'C'/.test(assertion);
    case 'routing': return /'archive' to be 'verify'|VERIFY_GRADE_BELOW_BAR/.test(assertion);
    case 'consumption': return /kind: consume|verify-grant/.test(assertion);
    default: return false;
  }
}

export function classify(group: 'existing' | 'generated', mutation: string, failures: Failure[]) {
  if (failures.some(t => t.failureMessages.some(m => /timed out|timeout of/i.test(m)))) return 'timeout';
  if (mutation === 'original') return failures.length ? 'invalid' : 'original';
  if (!failures.length) return 'survived';
  return failures.every(t => t.failureMessages.length && t.failureMessages.every(m => witness(group, mutation, m)))
    ? 'detected' : 'invalid';
}
