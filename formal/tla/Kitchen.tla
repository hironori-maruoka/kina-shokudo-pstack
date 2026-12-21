-------------------- MODULE Kitchen --------------------
EXTENDS Naturals, FiniteSets
CONSTANT Mode
VARIABLES issued, pending, acked, sent, saved, replies, attempts
vars == <<issued, pending, acked, sent, saved, replies, attempts>>
Ids == 1..2
Init == /\ attempts = [i \in Ids |-> 0] /\ issued = 0 /\ pending = 0 /\ acked = {}
        /\ sent = [i \in Ids |-> 0] /\ saved = [i \in Ids |-> 0]
        /\ replies = [i \in Ids |-> 0]
NewOrder == /\ pending = 0 /\ issued < 2 /\ issued \in (acked \cup {0})
            /\ issued' = issued + 1 /\ pending' = issued + 1
            /\ UNCHANGED <<sent, saved, replies, attempts, acked>>
Submit == /\ pending # 0 /\ attempts[pending] < 3
          /\ attempts' = [attempts EXCEPT ![pending] = @ + 1]
          /\ sent' = [sent EXCEPT ![pending] = @ + 1]
          /\ UNCHANGED <<issued, pending, saved, replies, acked>>
Commit(i) == /\ sent[i] > 0
             /\ sent' = [sent EXCEPT ![i] = @ - 1]
             /\ saved' = [saved EXCEPT ![i] = IF Mode = "duplicate" THEN @ + 1 ELSE 1]
             /\ replies' = [replies EXCEPT ![i] = @ + 1]
             /\ UNCHANGED <<issued, pending, acked, attempts>>
Receive(i) == /\ replies[i] > 0
              /\ replies' = [replies EXCEPT ![i] = @ - 1]
              /\ acked' = acked \cup {i}
              /\ pending' = IF Mode \in {"stale", "fixed"} \/ pending = i THEN 0 ELSE pending
              /\ UNCHANGED <<issued, sent, saved, attempts>>
Lose(i) == /\ replies[i] > 0
           /\ replies' = [replies EXCEPT ![i] = @ - 1]
           /\ UNCHANGED <<issued, pending, acked, sent, saved, attempts>>
Done == /\ (2 \in acked \/ (pending # 0 /\ attempts[pending] = 3)) /\ UNCHANGED vars
Next == NewOrder \/ Submit \/ (\E i \in Ids : Commit(i) \/ Receive(i) \/ Lose(i)) \/ Done
OneTicket == \A i \in Ids : saved[i] <= 1
KeepPending == issued = 0 \/ issued \in acked \/ pending = issued
========================================================
