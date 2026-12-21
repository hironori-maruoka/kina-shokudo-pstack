import Std

namespace Kina

structure Cart where
  curry : Nat
  ramen : Nat
  coffee : Nat
  deriving DecidableEq, Repr

def valid (c : Cart) : Prop :=
  c.curry ≤ 9 ∧ c.ramen ≤ 9 ∧ c.coffee ≤ 9 ∧ 0 < c.curry+c.ramen+c.coffee
instance (c : Cart) : Decidable (valid c) := by unfold valid; infer_instance
def price (c : Cart) := 800*c.curry + 900*c.ramen + 300*c.coffee

theorem bounds (c : Cart) (h : valid c) : 300 ≤ price c ∧ price c ≤ 18000 := by
  unfold valid at h
  unfold price
  omega
theorem basic : price ⟨1,0,1⟩ = 1100 := by decide

abbrev Key := Nat × Nat -- visit, request
structure Ticket where
  number : Nat
  cart : Cart
  deriving DecidableEq, Repr
structure Ledger where
  fresh : Nat
  row : Key → Option Ticket

def empty : Ledger := ⟨1,fun _ => none⟩
def insert (s : Ledger) (k : Key) (c : Cart) : Ledger :=
  ⟨s.fresh+1, fun j => if j = k then some ⟨s.fresh,c⟩ else s.row j⟩
def post (s : Ledger) (k : Key) (c : Cart) : Ledger × Nat :=
  if valid c then
    match s.row k with
    | none => (insert s k c,201)
    | some t => (s, if t.cart = c then 200 else 409)
  else (s,400)

theorem badInput (s : Ledger) (k : Key) (c : Cart) (h : ¬valid c) :
    post s k c = (s,400) := by simp [post,h]
theorem create (s : Ledger) (k : Key) (c : Cart) (ok : valid c) (h : s.row k = none) :
    post s k c = (insert s k c,201) ∧
    (post s k c).1.row k = some ⟨s.fresh,c⟩ := by simp [post,ok,h,insert]
theorem replay (s : Ledger) (k : Key) (t : Ticket) (ok : valid t.cart)
    (h : s.row k = some t) : post s k t.cart = (s,200) := by simp [post,ok,h]
theorem conflict (s : Ledger) (k : Key) (c : Cart) (t : Ticket) (ok : valid c)
    (h : s.row k = some t) (ne : t.cart ≠ c) :
    post s k c = (s,409) := by simp [post,ok,h,ne]
theorem unchanged (s : Ledger) (k j : Key) (c : Cart) (hne : j ≠ k) :
    (post s k c).1.row j = s.row j := by
  unfold post
  split
  · cases hs : s.row k <;> simp [insert,hne]
  · rfl

def history (s : Ledger) (visit request : Nat) := s.row (visit,request)
theorem privateHistory (s : Ledger) (v w r q : Nat) (c : Cart) (h : v ≠ w) :
    history (post s (w,r) c).1 v q = history s v q :=
  unchanged s (w,r) (v,q) c (by simp [h])

def well (s : Ledger) : Prop :=
  (∀ k t, s.row k = some t → t.number < s.fresh ∧ valid t.cart) ∧
  (∀ k j t u, s.row k = some t → s.row j = some u → t.number = u.number → k = j)

theorem insertWell (s : Ledger) (k : Key) (c : Cart) (hs : well s) (hc : valid c) :
    well (insert s k c) := by
  constructor
  · intro j t h
    by_cases eq : j = k
    · simp [insert,eq] at h
      subst t
      exact ⟨Nat.lt_succ_self _,hc⟩
    · simp [insert,eq] at h
      exact ⟨Nat.lt_succ_of_lt (hs.1 j t h).1,(hs.1 j t h).2⟩
  · intro j l t u ht hu same
    by_cases a : j = k <;> by_cases b : l = k
    · exact a.trans b.symm
    · simp [insert,a] at ht
      simp [insert,b] at hu
      subst t
      exact False.elim ((Nat.ne_of_lt (hs.1 l u hu).1) same.symm)
    · simp [insert,a] at ht
      simp [insert,b] at hu
      subst u
      exact False.elim ((Nat.ne_of_lt (hs.1 j t ht).1) same)
    · simp [insert,a] at ht
      simp [insert,b] at hu
      exact hs.2 j l t u ht hu same

theorem stepWell (s : Ledger) (k : Key) (c : Cart) (hs : well s) :
    well (post s k c).1 := by
  by_cases h : valid c
  · cases e : s.row k
    · simpa [post,h,e] using insertWell s k c hs h
    · simpa [post,h,e] using hs
  · simpa [post,h] using hs

abbrev Event := Key × Cart
def run (s : Ledger) : List Event → Ledger
  | [] => s
  | (k,c)::xs => run (post s k c).1 xs

theorem runWell (s : Ledger) (xs : List Event) (hs : well s) :
    well (run s xs) := by
  induction xs generalizing s with
  | nil => exact hs
  | cons x xs ih => exact ih _ (stepWell s x.1 x.2 hs)

theorem allOrders (xs : List Event) : well (run empty xs) :=
  runWell empty xs (by simp [well,empty])

theorem immutable (s : Ledger) (xs : List Event) (j : Key) (t : Ticket)
    (h : s.row j = some t) : (run s xs).row j = some t := by
  induction xs generalizing s with
  | nil => exact h
  | cons x xs ih =>
    apply ih
    by_cases hj : j = x.1
    · rw [← hj]
      by_cases ok : valid x.2 <;> simp [post,ok,h]
    · exact (unchanged s x.1 j x.2 hj).trans h

theorem newIntent (s : Ledger) (k j : Key) (t : Ticket) (hs : well s)
    (old : s.row k = some t) (missing : s.row j = none) :
    (post s j t.cart).1.row j = some ⟨s.fresh,t.cart⟩ ∧ s.fresh ≠ t.number :=
  ⟨(create s j _ (hs.1 k t old).2 missing).2, (Nat.ne_of_lt (hs.1 k t old).1).symm⟩

def ack (pending : Option Key) (reply : Key) : Option Key :=
  if pending = some reply then none else pending
theorem staleSafe (p r : Key) (h : p ≠ r) : ack (some p) r = some p := by
  simp [ack,h]
theorem ownAck (p : Key) : ack (some p) p = none := by simp [ack]
theorem manyLate (p : Key) (xs : List Key) (h : p ∉ xs) :
    xs.foldl ack (some p) = some p := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    simp only [List.mem_cons,not_or] at h
    rw [List.foldl_cons, staleSafe _ _ h.1]
    exact ih h.2

inductive Phase where
  | waiting
  | cooking (worker : Nat)
  | served (worker : Nat)
  deriving DecidableEq, Repr
open Phase

def patch (staff : Bool) (worker target : Nat) (p : Option Phase) : Option Phase × Nat :=
  if staff then
    match p, target with
    | none, _ => (none,404)
    | some waiting, 1 => (some (cooking worker),200)
    | some (cooking w), 2 => (some (served w),200)
    | _, _ => (p,409)
  else (p,403)

theorem unauthorized (p : Option Phase) (i n : Nat) :
    patch false i n p = (p,403) := by rfl
theorem notFound (i n : Nat) : patch true i n none = (none,404) := by rfl
theorem noSkip (i : Nat) : patch true i 2 (some waiting) = (some waiting,409) := by rfl
theorem oneWinner (i j : Nat) :
    patch true i 1 (some waiting) = (some (cooking i),200) ∧
    patch true j 1 (patch true i 1 (some waiting)).1 = (some (cooking i),409) :=
  ⟨rfl,rfl⟩
theorem finish (i j : Nat) : patch true j 2 (some (cooking i)) = (some (served i),200) := by rfl
theorem servedFinal (i j n : Nat) : patch true j n (some (served i)) = (some (served i),409) := by rfl

def rank : Phase → Nat
  | waiting => 0
  | cooking _ => 1
  | served _ => 2
def cook : Phase → Option Nat
  | waiting => none
  | cooking i | served i => some i
def change (p : Phase) (e : Nat × Nat) :=
  ((patch true e.1 e.2 (some p)).1).getD p

theorem stepRank (p : Phase) (e : Nat × Nat) :
    rank p ≤ rank (change p e) ∧ rank (change p e) ≤ rank p + 1 := by
  rcases e with ⟨w, n⟩
  cases n with
  | zero => cases p <;> simp [change,patch,rank]
  | succ n =>
    cases n with
    | zero => cases p <;> simp [change,patch,rank]
    | succ n => cases n <;> cases p <;> simp [change,patch,rank]

theorem progress (p : Phase) (xs : List (Nat × Nat)) :
    rank p ≤ rank (xs.foldl change p) := by
  induction xs generalizing p with
  | nil => exact Nat.le_refl _
  | cons e xs ih => exact Nat.le_trans (stepRank p e).1 (ih _)

theorem keepCook (p : Phase) (i : Nat) (h : cook p = some i)
    (xs : List (Nat × Nat)) : cook (xs.foldl change p) = some i := by
  induction xs generalizing p with
  | nil => exact h
  | cons e xs ih =>
    apply ih
    rcases e with ⟨w, n⟩
    cases p with
    | waiting => contradiction
    | served k => exact h
    | cooking k =>
      rcases n with _ | _ | _ | _ <;> exact h

-- After decoding a JSON array, a row is (product code, positive quantity).
-- Codes 0/1/2 are curry/ramen/coffee; duplicates are forbidden.
abbrev Lines := List (Nat × Nat)
def good (xs : Lines) : Prop :=
  xs ≠ [] ∧ (xs.map Prod.fst).Nodup ∧
  ∀ x ∈ xs, x.1 < 3 ∧ 1 ≤ x.2 ∧ x.2 ≤ 9
instance (xs : Lines) : Decidable (good xs) := by unfold good; infer_instance
def qty (xs : Lines) (sku : Nat) :=
  (xs.map (fun x => if x.1 = sku then x.2 else 0)).sum
def normalize (xs : Lines) : Cart := ⟨qty xs 0,qty xs 1,qty xs 2⟩
def submit (s : Ledger) (k : Key) (xs : Lines) :=
  if good xs then post s k (normalize xs) else (s,400)
theorem invalidLines (s : Ledger) (k : Key) (xs : Lines) (h : ¬good xs) :
    submit s k xs = (s,400) := by simp [submit,h]
theorem permute (xs ys : Lines) (p : xs.Perm ys) : normalize xs = normalize ys := by
  have same (n : Nat) : qty xs n = qty ys n := by
    induction p with
    | nil => rfl
    | cons x _ ih => simpa [qty] using congrArg (fun v => (if x.1 = n then x.2 else 0) + v) ih
    | swap x y xs => simp [qty, Nat.add_left_comm]
    | trans _ _ ih₁ ih₂ => exact ih₁.trans ih₂
  unfold normalize
  rw [same 0, same 1, same 2]
theorem orderIndependent (s : Ledger) (k : Key) (xs ys : Lines) (p : xs.Perm ys)
    (hx : good xs) (hy : good ys) : submit s k xs = submit s k ys := by
  simp [submit,hx,hy,permute xs ys p]
theorem exampleReject : ¬ good [(0,1),(0,1)] ∧ ¬ good [(3,2)] ∧
    ¬ good [(2,0)] ∧ ¬ good [(1,10)] ∧ ¬ good [] := by decide

theorem zeroAbsent (xs : Lines) (n : Nat) (h : n ∉ xs.map Prod.fst) : qty xs n = 0 := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    simp at h
    have no : n ∉ xs.map Prod.fst := by simpa using h.2
    have rest := ih no
    simp [qty] at rest ⊢
    simp [Ne.symm h.1,rest]

theorem qtyLimit (xs : Lines) (n : Nat) (nd : (xs.map Prod.fst).Nodup)
    (cap : ∀ x ∈ xs, x.2 ≤ 9) : qty xs n ≤ 9 := by
  induction xs with
  | nil => exact Nat.zero_le _
  | cons x xs ih =>
    rw [List.map_cons, List.nodup_cons] at nd
    have rest := ih nd.2 (fun y hy => cap y (by simp [hy]))
    have top := cap x (by simp)
    have step : qty (x::xs) n = (if x.1 = n then x.2 else 0) + qty xs n := by simp [qty]
    rw [step]
    by_cases h : x.1 = n
    · subst n
      simp [zeroAbsent xs _ nd.1,top]
    · simpa [h] using rest

theorem normalizedValid (xs : Lines) (h : good xs) : valid (normalize xs) := by
  have cap (n : Nat) := qtyLimit xs n h.2.1 (fun x hx => (h.2.2 x hx).2.2)
  refine ⟨cap 0,cap 1,cap 2,?_⟩
  cases xs with
  | nil => exact False.elim (h.1 rfl)
  | cons x xs =>
    obtain ⟨sku,lo,_⟩ := h.2.2 x (by simp)
    have possibilities : x.1 = 0 ∨ x.1 = 1 ∨ x.1 = 2 := by omega
    rcases possibilities with he|he|he <;> simp [normalize,qty,he] <;> omega

theorem reorderedRetry (s : Ledger) (k : Key) (xs ys : Lines) (p : xs.Perm ys)
    (hx : good xs) (hy : good ys) (h : s.row k = none) :
    submit (submit s k xs).1 k ys = ((submit s k xs).1,200) := by
  have v := normalizedValid xs hx
  have orig := (create s k _ v h).2
  rw [← orderIndependent _ _ xs ys p hx hy]
  simp only [submit,ite_eq_left hx]
  exact replay _ _ ⟨s.fresh,normalize xs⟩ v orig
end Kina
