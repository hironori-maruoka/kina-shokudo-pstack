import Kina
open Kina

def encode (c : Cart) : Lines :=
  [(0,c.curry),(1,c.ramen),(2,c.coffee)].filter (fun x => x.2 != 0)

def main : IO Unit := do
  for a in [:10] do
    for b in [:10] do
      for c in [:10] do
        let xs := encode ⟨a,b,c⟩
        let (s,first) := submit empty (7,1) xs
        let (r,again) := submit s (7,1) xs.reverse
        let (r,conflictCode) := submit r (7,1) (if a = 1 then [(0,2)] else [(0,1)])
        let (r,newCode) := submit r (7,2) xs
        let (r,other) := submit r (8,1) xs
        let yen := ((history r 7 1).map (fun x => price x.cart)).getD 0
        IO.println s!"{a},{b},{c},{first},{again},{conflictCode},{newCode},{other},{yen},{r.fresh-1}"
