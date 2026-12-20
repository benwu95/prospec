import Lean.Data.Json

inductive Result where
  | PASS | WARN | FAIL | «not-applicable» | «not-adjudicated»
  deriving DecidableEq, Lean.FromJson

structure Input where
  machine : List Result
  fresh : List Result
  session : List Result
  extraFresh : List Result
  extraSession : List Result
  warnings : Nat
  lateCaptureAdvisory : Bool
  deriving Lean.FromJson

inductive Grade where
  | S | A | B | C | D
  deriving DecidableEq, Lean.ToJson

def advances : Grade → Bool
  | .S | .A => true
  | _ => false

def classify : Nat → Nat → Bool → Grade
  | 0, 0, false => .S
  | 0, 0, true | 0, 1, _ | 0, 2, _ => .A
  | 0, _, _ => .B
  | 1, _, _ | 2, _, _ => .C
  | _, _, _ => .D

def score (i : Input) (inSession : Bool) : Grade :=
  let rows := i.machine ++ i.fresh ++ i.session
  let warnings := rows.count .WARN + rows.count .«not-adjudicated»
  classify (rows.count .FAIL) (max i.warnings warnings) (inSession || i.lateCaptureAdvisory)

def rawGrade (i : Input) := score i (!i.session.isEmpty)
def finalGrade (i : Input) := score i (!(i.session ++ i.extraSession).isEmpty)

def cap (g : Grade) := if g = .S then Grade.A else g

private theorem scoreCap (i : Input) (s : Bool) :
    score { i with lateCaptureAdvisory := true } s =
      cap (score { i with lateCaptureAdvisory := false } s) := by
  unfold score
  dsimp only
  cases s <;> simp [classify, cap] <;> split <;> simp_all

theorem lateCaptureEffect (i : Input) :
    rawGrade { i with lateCaptureAdvisory := true } =
      cap (rawGrade { i with lateCaptureAdvisory := false }) ∧
    finalGrade { i with lateCaptureAdvisory := true } =
      cap (finalGrade { i with lateCaptureAdvisory := false }) :=
  ⟨scoreCap i _, scoreCap i _⟩

theorem failureExcludesTop (i : Input) (h : Result.FAIL ∈ i.machine ++ i.fresh ++ i.session) :
    finalGrade i ≠ .S ∧ finalGrade i ≠ .A := by
  have positive := List.count_pos_iff.mpr h
  unfold finalGrade score classify
  dsimp only
  split <;> simp_all

theorem sessionExcludesS (i : Input) (h : i.session ++ i.extraSession ≠ []) :
    finalGrade i ≠ .S := by
  unfold finalGrade score
  rw [List.isEmpty_eq_false_iff.mpr h]
  unfold classify
  dsimp only
  split <;> simp_all

theorem advancementOnlySA (g : Grade) (h : advances g = true) :
    g = .S ∨ g = .A := by
  cases g <;> simp_all [advances]
