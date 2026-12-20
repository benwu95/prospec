import assert from 'node:assert/strict';

const declarations = ['rawGrade', 'finalGrade', 'advances',
  'failureExcludesTop', 'sessionExcludesS', 'advancementOnlySA', 'lateCaptureEffect'];

export function checkSource(text: string) {
  assert.doesNotMatch(text.replaceAll('#print axioms ', ''), /\b(?:sorry(?:Ax)?|admit|axioms?)\b/);
}

export function checkProofs(output: string) {
  const lines = output.trim().split(/\r?\n/);
  assert.equal(lines.length, declarations.length);
  for (const name of declarations) {
    const line = lines.find(row => row.startsWith("'" + name + "' "));
    assert.ok(line, 'Missing declaration: ' + name);
    const dependencies = line.slice(name.length + 3);
    if (dependencies === 'does not depend on any axioms') continue;
    const list = /^depends on axioms: \[([^\]]+)\]$/.exec(dependencies)?.[1];
    assert.ok(list, line);
    for (const axiom of list.split(', ')) {
      assert.ok(['propext', 'Classical.choice', 'Quot.sound'].includes(axiom), line);
    }
  }
}

export function parseRows(output: string, total: number) {
  const rows = output.trim().split(/\r?\n/);
  assert.ok(total > 0);
  assert.equal(rows.length, total);
  return rows.map((line, index) => {
    const match = /^(\d+) ([SABCD] [SABCD] (?:true|false))$/.exec(line);
    assert.ok(match && match[1] === String(index) && match[2], 'Invalid response: ' + line);
    return match[2];
  });
}
