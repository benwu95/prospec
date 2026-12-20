import Grade

example (i : Input) (h : Result.FAIL ∈ i.machine ++ i.fresh ++ i.session) :
    finalGrade i ≠ .S ∧ finalGrade i ≠ .A := failureExcludesTop i h

example (i : Input) (h : i.session ++ i.extraSession ≠ []) :
    finalGrade i ≠ .S := sessionExcludesS i h

example (g : Grade) (h : advances g = true) :
    g = .S ∨ g = .A := advancementOnlySA g h

example (i : Input) :
    rawGrade { i with lateCaptureAdvisory := true } =
      cap (rawGrade { i with lateCaptureAdvisory := false }) ∧
    finalGrade { i with lateCaptureAdvisory := true } =
      cap (finalGrade { i with lateCaptureAdvisory := false }) := lateCaptureEffect i

#print axioms rawGrade
#print axioms finalGrade
#print axioms advances
#print axioms failureExcludesTop
#print axioms sessionExcludesS
#print axioms advancementOnlySA
#print axioms lateCaptureEffect
