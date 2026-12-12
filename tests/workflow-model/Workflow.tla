--------------------------- MODULE Workflow ---------------------------
EXTENDS Naturals
CONSTANT ReadStale
VARIABLE s

Planning == {"story", "plan", "tasks"}
Passing == {"S", "A"}
Low == {"B", "C", "D"}
Required == {"tasks", "tests", "review", "delta", "knowledge"}
Limit == 2

Start == [status |-> "story", passed |-> FALSE, signed |-> FALSE,
          tried |-> {}, valid |-> {}, metadata |-> TRUE, grade |-> "none",
          previous |-> "none", failures |-> 0, pending |-> FALSE,
          stable |-> FALSE, endState |-> "active"]

\* The second root represents pre-schema data, never produced by new writes.
Init == s \in {Start, [Start EXCEPT !.status = "verified", !.valid = Required,
                                    !.metadata = FALSE]}

CanAdvance(target) ==
    /\ ~s.pending
    /\ CASE target = "plan"        -> s.status = "story"
         [] target = "tasks"       -> s.status = "plan" /\ s.passed
         [] target = "implemented" -> s.status = "tasks" /\ s.passed

PlanStep ==
    \/ /\ s.status \in {"plan", "tasks"} /\ ~s.passed
       /\ s' = [s EXCEPT !.passed = TRUE]
    \/ /\ s.status = "plan" /\ s.passed /\ ~s.signed
       /\ s' = [s EXCEPT !.signed = TRUE]
    \/ \E target \in {"plan", "tasks", "implemented"} :
          /\ CanAdvance(target)
          /\ s' = [s EXCEPT !.status = target, !.passed = FALSE, !.signed = FALSE,
                            !.tried = {}, !.valid = IF target = "implemented"
                                                  THEN {"tasks", "tests", "knowledge"} ELSE {}]

CanVerify == s.status \in {"implemented", "verified"}

Record(g) ==
    LET count == IF g \in Passing THEN 0 ELSE s.failures + 1
    IN s' = [s EXCEPT !.previous = s.grade, !.grade = g, !.failures = count,
                      !.status = IF g \in Passing THEN "verified" ELSE s.status,
                      !.pending = count >= Limit]

\* Probe the station gate with every other prerequisite satisfied. A refusal
\* changes only the observation, once per grade to avoid masking deadlocks.
DirectVerify(g) ==
    /\ ~s.pending
    /\ (s.status \in Planning \/ s.valid = Required)
    /\ IF CanVerify
       THEN Record(g)
       ELSE /\ g \in Passing \ s.tried
            /\ s' = [s EXCEPT !.tried = @ \cup {g}]

Refresh ==
    /\ CanVerify /\ s.valid # Required
    /\ s' = [s EXCEPT !.valid = Required]

Interference ==
    /\ ~s.stable /\ ~s.pending
    /\ \/ /\ \E g \in Passing \cup Low : DirectVerify(g)
          /\ s' # s
       \/ /\ s.status = "verified"
          /\ \E item \in s.valid : s' = [s EXCEPT !.valid = @ \ {item}]
       \* Independent pending fixtures, including a high grade with no other fault.
       \/ /\ (s.status = "tasks" /\ s.passed)
             \/ (s.status = "verified" /\ s.grade \in Passing /\ s.valid = Required)
          /\ s' = [s EXCEPT !.pending = TRUE]

AwaitSignoff == s.status = "plan" /\ s.passed /\ ~s.signed
NeedsHuman == AwaitSignoff \/ s.pending
Human ==
    \/ /\ NeedsHuman
       /\ s' = [s EXCEPT !.endState = "waiting"]
    \/ /\ s.pending
       /\ IF s.status = "tasks"
          THEN s' = [s EXCEPT !.pending = FALSE]
          ELSE \E g \in Passing : Record(g)

\* Target the modern fixture so the shortest witness starts at story.
Observed == IF ReadStale /\ s.metadata /\ s.grade = "C" /\ s.previous = "A"
            THEN s.previous ELSE s.grade

Route ==
    IF NeedsHuman THEN "human"
    ELSE CASE s.status = "story" -> "plan"
           [] s.status = "plan" -> IF s.passed THEN "tasks" ELSE "plan"
           [] s.status = "tasks" -> IF s.passed THEN "implement" ELSE "tasks"
           [] s.status = "implemented" -> IF "review" \in s.valid THEN "verify" ELSE "review"
           [] s.status = "verified" ->
              IF Observed \in Low THEN "verify"
              ELSE IF "knowledge" \in s.valid THEN "archive" ELSE "sync"

CanArchive(allowIncomplete) ==
    /\ s.status = "verified" /\ ~s.pending /\ s.grade \notin Low
    /\ allowIncomplete \/ (s.metadata /\ s.grade \in Passing)
    /\ Required \subseteq s.valid

Archive ==
    \E flag \in BOOLEAN :
        /\ CanArchive(flag)
        /\ s' = [s EXCEPT !.endState = IF flag THEN "waived" ELSE "normal"]

LatestWins == s.status = "verified" /\ s.grade \in {"B", "C", "D"} => Route # "archive"

RetryBound == s.failures <= Limit /\ (s.failures = Limit => s.pending)
StationGates ==
    /\ s.status \in Planning => (~CanVerify /\ s.grade = "none")
    /\ CanAdvance("implemented") => (s.status = "tasks" /\ s.passed /\ ~s.pending)
    /\ CanAdvance("tasks") => (s.status = "plan" /\ s.passed /\ ~s.pending)
    /\ AwaitSignoff => (Route = "human" /\ CanAdvance("tasks"))
    /\ s.status \in {"plan", "tasks"} /\ ~s.passed => Route = s.status

AllCurrent == /\ "tasks" \in s.valid /\ "tests" \in s.valid
              /\ "review" \in s.valid /\ "delta" \in s.valid /\ "knowledge" \in s.valid
NoAdmission == ~CanArchive(FALSE) /\ ~CanArchive(TRUE)
EvidenceGate == ~AllCurrent => NoAdmission
EscalationGate == s.pending => (NoAdmission /\ Route = "human")
GradeGate == s.grade \in Low => NoAdmission
MetadataGate ==
    s.status = "verified" /\ AllCurrent /\ ~s.pending /\ s.grade \notin Low =>
        /\ CanArchive(TRUE)
        /\ CanArchive(FALSE) = (s.metadata /\ s.grade # "none")

Archived == s.endState \in {"normal", "waived"}
SafeArchive ==
    Archived =>
        /\ s.status = "verified" /\ ~s.pending /\ AllCurrent
        /\ s.grade \in {"S", "A", "none"}
        /\ s.endState = "normal" => (s.metadata /\ s.grade # "none")

ForwardOnly == [][/\ s.status = "verified" => s'.status = "verified"
                  /\ s.status \in Planning => s'.status # "verified"]_s

Done == s.endState # "active"

Advance ==
    /\ ~Done
    /\ \/ PlanStep
       \/ Refresh
       \/ /\ s.status = "implemented" \/ s.grade \in Low
          /\ \E g \in Passing : DirectVerify(g)
       \/ Human
       \/ Archive

Stabilize == ~Done /\ ~s.stable /\ s' = [s EXCEPT !.stable = TRUE]
Next ==
    \/ Advance
    \/ Stabilize
    \/ (~Done /\ Interference)
    \/ (Done /\ UNCHANGED s)

Spec == Init /\ [][Next]_s /\ WF_s(Stabilize) /\ WF_s(Advance)
Progress == <>(Archived \/ (s.endState = "waiting" /\ NeedsHuman))
=======================================================================
