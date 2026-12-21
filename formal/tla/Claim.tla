------------------------ MODULE Claim ------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Mode
VARIABLES phase, seen, won, owner
vars == <<phase, seen, won, owner>>
Devices == {1,2}
Init == phase = 0 /\ seen = {} /\ won = {} /\ owner = 0
Read(i) == /\ phase = 0 /\ i \notin seen
           /\ seen' = seen \cup {i} /\ UNCHANGED <<phase, won, owner>>
ClaimOrder(i) == /\ i \in seen /\ i \notin won
                 /\ (phase = 0 \/ Mode = "staleRead")
                 /\ won' = won \cup {i} /\ owner' = i
                 /\ phase' = 1 /\ UNCHANGED seen
Serve == /\ (phase = 1 \/ (Mode = "skip" /\ phase = 0))
         /\ phase' = 2 /\ UNCHANGED <<seen, won, owner>>
End == phase = 2 /\ UNCHANGED vars
Next == (\E i \in Devices : Read(i) \/ ClaimOrder(i)) \/ Serve \/ End
SingleWinner == Cardinality(won) <= 1
HasCook == phase = 0 \/ owner \in won
NoSkip == phase # 2 \/ won # {}
===============================================================
