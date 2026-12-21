----------------------- MODULE Store -----------------------
EXTENDS Naturals, FiniteSets
CONSTANT Mode
VARIABLES heads, lines, orders, tx, used, live, result, visible
vars == <<heads, lines, orders, tx, used, live, result, visible>>
(* IDs 1,2 share a request ID but come from different visits.
   ID 3 is a new order in visit 1. Attempt 4 reuses ID 1 with new contents. *)
Ops == 1..4
Keys == 1..3
Key(i) == IF i = 4 THEN 1 ELSE i
Contents(i) == IF i = 4 THEN 2 ELSE 1
Visit(k) == IF k = 2 THEN 2 ELSE 1
Init == /\ heads = {} /\ lines = {} /\ orders = [k \in Keys |-> 0]
        /\ tx = 0 /\ used = {} /\ live = TRUE
        /\ result = [i \in Ops |-> 0] /\ visible = [v \in 1..2 |-> {}]
Begin(i) == /\ live /\ tx = 0 /\ i \notin used
            /\ tx' = i
            /\ heads' = IF Mode = "partial" THEN heads \cup {Key(i)} ELSE heads
            /\ UNCHANGED <<used, live, lines, orders, result, visible>>
Crash == /\ tx # 0 /\ live
         /\ live' = FALSE /\ tx' = 0
         /\ UNCHANGED <<heads, lines, orders, used, result, visible>>
Restart == /\ ~live /\ live' = TRUE
           /\ UNCHANGED <<heads, lines, orders, tx, used, result, visible>>
Finish == /\ live /\ tx # 0
          /\ LET k == Key(tx)
                 old == orders[k]
                 c == Contents(tx)
             IN /\ orders' = [orders EXCEPT ![k] = IF old = 0 \/ Mode = "overwrite" THEN c ELSE old]
                /\ result' = [result EXCEPT ![tx] = IF old = 0 THEN 201 ELSE IF old = c THEN 200 ELSE 409]
                /\ heads' = heads \cup {k} /\ lines' = lines \cup {k}
          /\ used' = used \cup {tx} /\ tx' = 0
          /\ UNCHANGED <<live, visible>>
Read(v) == /\ live /\ visible' = [visible EXCEPT ![v] = {k \in heads : Visit(k) = v \/ Mode = "tableOnly"}]
           /\ UNCHANGED <<tx,live,used,heads,lines,orders,result>>
Next == (\E i \in Ops : Begin(i)) \/ Crash \/ Restart \/ Finish \/ (\E v \in 1..2 : Read(v))
Atomic == heads = lines /\ heads = {k \in Keys : orders[k] # 0}
Private == \A v \in 1..2 : \A k \in visible[v] : Visit(k) = v
KeepFirst == \A i \in used : result[i] = 201 => orders[Key(i)] = Contents(i)
RejectConflict == \A i \in used : result[i] = 409 => orders[Key(i)] # Contents(i)
OwnIntent == \A i \in used : i \in {2,3} => result[i] = 201
===========================================================
