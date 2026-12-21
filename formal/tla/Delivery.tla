-------------------- MODULE Delivery --------------------
EXTENDS Naturals
CONSTANT LossBudget
VARIABLES phase, tries, lost, stored
vars == <<phase, tries, lost, stored>>
Init == phase = "ready" /\ tries = 0 /\ lost = 0 /\ stored = FALSE
Send == /\ phase = "ready" /\ tries < 3
        /\ tries' = tries + 1 /\ phase' = "inFlight" /\ UNCHANGED <<lost,stored>>
Commit == /\ phase = "inFlight" /\ stored' = TRUE /\ phase' = "reply"
          /\ UNCHANGED <<tries,lost>>
Lose == /\ phase = "reply" /\ lost < LossBudget
        /\ phase' = IF tries = 3 THEN "unconfirmed" ELSE "ready"
        /\ lost' = lost + 1 /\ UNCHANGED <<tries, stored>>
Confirm == /\ phase = "reply" /\ phase' = "confirmed"
           /\ UNCHANGED <<tries,lost,stored>>
Terminal == phase \in {"unconfirmed","confirmed"} /\ UNCHANGED vars
Next == Send \/ Commit \/ Lose \/ Confirm \/ Terminal
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
NoFalseSuccess == phase # "confirmed" \/ stored
EventuallyConfirmed == <>(phase = "confirmed")
=========================================================
