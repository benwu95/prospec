---------------------------- MODULE Batch ----------------------------
EXTENDS Naturals, Sequences
CONSTANT Fault
VARIABLES initial, current, results

Overlap == <<1, 1, 2>>
Separate == <<1, 2>>
Init ==
    /\ initial \in {Overlap, Separate}
    /\ current = initial
    /\ results = <<>>

\* Only the second target can change, after the first publication.
Redirect ==
    /\ initial = Separate /\ results = <<"published">> /\ current = initial
    /\ current' = [current EXCEPT ![2] = 1]
    /\ UNCHANGED <<initial, results>>

Process ==
    LET i == Len(results) + 1
        conflict == \E j \in DOMAIN initial : j # i /\ initial[j] = initial[i]
        reject == (Fault # "skipConflict" /\ conflict)
               \/ (Fault # "skipRecheck" /\ current[i] # initial[i])
    IN /\ i <= Len(initial)
       /\ results' = Append(results, IF reject THEN "held" ELSE "published")
       /\ UNCHANGED <<initial, current>>

Done == Len(results) = Len(initial)
Next == Redirect \/ Process \/ (Done /\ UNCHANGED <<initial, current, results>>)

NoConflict ==
    \A i \in DOMAIN results :
        results[i] = "published" =>
            \A j \in DOMAIN initial \ {i} : initial[j] # initial[i]

NoChangedTarget ==
    \A i \in DOMAIN results : results[i] = "published" => current[i] = initial[i]

IndependentPublished == initial = Overlap /\ results = <<"held", "held", "published">>
RedirectHeld ==
    /\ initial = Separate /\ current = <<1, 1>>
    /\ results = <<"published", "held">>
CompleteBatch ==
    Done => IndependentPublished \/ RedirectHeld
            \/ (initial = Separate /\ current = initial /\ results = <<"published", "published">>)
======================================================================
