-------------------------- MODULE MergeEvidence --------------------------
CONSTANT SkipMerge
VARIABLES linked, atMerge, live, eligible, phase
inputs == <<linked, atMerge, live, eligible>>

Init ==
    /\ linked \in BOOLEAN
    /\ atMerge \in BOOLEAN
    /\ live = TRUE
    /\ eligible \in BOOLEAN
    /\ phase = "preview"

Preview ==
    /\ phase = "preview"
    /\ phase' = "ready"
    /\ UNCHANGED inputs

Change ==
    /\ phase = "ready" /\ live
    /\ live' = FALSE
    /\ UNCHANGED <<phase, linked, atMerge, eligible>>

Decide ==
    /\ phase = "ready"
    /\ phase' = IF linked /\ (atMerge \/ SkipMerge) /\ live /\ eligible
                THEN "reuse" ELSE "hold"
    /\ UNCHANGED inputs

Next == Preview \/ Change \/ Decide
        \/ (phase \in {"hold", "reuse"} /\ UNCHANGED <<inputs, phase>>)
Reused == phase = "reuse"
Safe == Reused => linked /\ atMerge /\ live /\ eligible
=========================================================================
