import Grade

open Lean

def label (grade : Grade) : String :=
  (toJson grade).getStr?.toOption.getD "invalid"

def main : IO Unit := do
  let stdin ← IO.getStdin
  repeat
    let line ← stdin.getLine
    if line.isEmpty then break
    let .ok (index, i) := Json.parse line >>= fromJson? (α := Nat × Input)
      | throw (IO.userError "invalid grade input")
    let grade := finalGrade i
    IO.println s!"{index} {label (rawGrade i)} {label grade} {advances grade}"
