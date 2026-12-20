--------------------------- MODULE Backfill ---------------------------
CONSTANT Fault
VARIABLES phase, valid, marked, reviewed
vars == <<phase, valid, marked, reviewed>>

Init ==
    /\ phase = "draft"
    /\ valid \in BOOLEAN
    /\ marked \in BOOLEAN
    /\ reviewed = FALSE

Inspect ==
    /\ phase = "draft"
    /\ phase' = IF valid \/ Fault = "acceptBroken" THEN "review" ELSE "error"
    /\ UNCHANGED <<valid, marked, reviewed>>

Confirm ==
    /\ phase = "review" /\ ~reviewed
    /\ reviewed' = TRUE /\ marked' = FALSE
    /\ UNCHANGED <<phase, valid>>

Start ==
    /\ phase = "review" /\ ~marked /\ (reviewed \/ Fault = "skipReview")
    /\ phase' = "promoting"
    /\ UNCHANGED <<valid, marked, reviewed>>

Finish ==
    /\ phase = "promoting"
    /\ phase' = "implemented"
    /\ UNCHANGED <<valid, marked, reviewed>>

Next == Inspect \/ Confirm \/ Start \/ Finish
        \/ (phase \in {"error", "implemented"} /\ UNCHANGED vars)

ValidRoute == (phase \in {"review", "promoting", "implemented"}) => valid
Reviewed == (phase \in {"promoting", "implemented"}) => (reviewed /\ ~marked)
=======================================================================
