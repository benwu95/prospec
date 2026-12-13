import { describe, expect, it } from 'vitest';
import { checkProofs, checkSource, parseRows } from '../../lean-grade/validate.js';

const proofs = [
  "'rawGrade' does not depend on any axioms",
  "'finalGrade' does not depend on any axioms",
  "'advances' does not depend on any axioms",
  "'failureExcludesTop' depends on axioms: [propext]",
  "'sessionExcludesS' does not depend on any axioms",
  "'advancementOnlySA' does not depend on any axioms",
].join('\n');

describe('grade model evidence', () => {
  it('requires each theorem exactly once and rejects unknown assumptions', () => {
    checkProofs(proofs);
    expect(() => checkProofs('')).toThrow();
    expect(() => checkProofs(proofs.split('\n').slice(1).join('\n'))).toThrow();
    expect(() => checkProofs(proofs.replace('advancementOnlySA', 'sessionExcludesS'))).toThrow();
    expect(() => checkProofs(proofs.replace('propext', 'propext, sorryAx'))).toThrow();
    expect(() => checkProofs(proofs.replace('propext', 'assumeResult'))).toThrow();
  });

  it('rejects proof holes and new axioms even outside the dependency closure', () => {
    checkSource('theorem ok : True := by trivial');
    expect(() => checkSource('example : False := sorryAx False false')).toThrow();
    expect(() => checkSource('def rawGrade := sorryAx Grade false')).toThrow();
    for (const token of ['sorry', 'admit', 'sorryAx', 'axiom', 'axioms']) {
      expect(() => checkSource('theorem gap : True := by ' + token)).toThrow();
    }
  });

  it('requires a nonempty, complete, ordered response in the grade vocabulary', () => {
    expect(parseRows('0 S A true\n1 C C false\n', 2)).toEqual(['S A true', 'C C false']);
    expect(() => parseRows('', 0)).toThrow();
    expect(() => parseRows('0 S A true', 2)).toThrow();
    expect(() => parseRows('0 S A true\n0 S A true', 2)).toThrow();
    expect(() => parseRows('0 S X true', 1)).toThrow();
    expect(() => parseRows('0 S A true\n1 C C false', 1)).toThrow();
  });
});
