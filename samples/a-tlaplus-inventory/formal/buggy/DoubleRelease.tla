------------------------------ MODULE DoubleRelease ------------------------------
(***************************************************************************)
(* SPEC A: concurrent stock reservation with a versioned store (CAS).      *)
(* Requirements R1..R8 of SPEC.md are mapped to the definitions below.     *)
(***************************************************************************)
EXTENDS Naturals, Integers

(* MUTANT: a released order can be released again (counted twice). Expect R2. *)

CONSTANTS Stock,   \* initial stock (>= 1)
          Qty      \* sequence: Qty[o] = quantity of order o (>= 1)

ASSUME Stock \in Nat /\ Stock >= 1
ASSUME \A i \in DOMAIN Qty : Qty[i] \in Nat /\ Qty[i] >= 1

Orders   == DOMAIN Qty
Statuses == {"new", "reserved", "sold", "released", "rejected"}
Terminal == {"sold", "released", "rejected"}

VARIABLES remaining,  \* store: remaining stock
          version,    \* store: version number
          status,     \* status[o]
          pc,         \* pc[o] \in {"idle","read","done"}: reservation step
          readRem,    \* value of remaining read by o (R6 step 1)
          readVer     \* value of version read by o (R6 step 1)

vars == <<remaining, version, status, pc, readRem, readVer>>

RECURSIVE SumOver(_)
SumOver(S) == IF S = {} THEN 0
              ELSE LET o == CHOOSE x \in S : TRUE
                   IN Qty[o] + SumOver(S \ {o})

ReservedSum == SumOver({o \in Orders : status[o] = "reserved"})
SoldSum     == SumOver({o \in Orders : status[o] = "sold"})

TypeOK ==
  /\ remaining \in Int
  /\ version \in Nat
  /\ status \in [Orders -> Statuses]
  /\ pc \in [Orders -> {"idle", "read", "done"}]
  /\ readRem \in [Orders -> Int]
  /\ readVer \in [Orders -> Nat]

Init ==
  /\ remaining = Stock
  /\ version = 0
  /\ status = [o \in Orders |-> "new"]
  /\ pc = [o \in Orders |-> "idle"]
  /\ readRem = [o \in Orders |-> 0]
  /\ readVer = [o \in Orders |-> 0]

(* R6 step 1: read the store (remaining, version). *)
Read(o) ==
  /\ status[o] = "new" /\ pc[o] = "idle"
  /\ readRem' = [readRem EXCEPT ![o] = remaining]
  /\ readVer' = [readVer EXCEPT ![o] = version]
  /\ pc' = [pc EXCEPT ![o] = "read"]
  /\ UNCHANGED <<remaining, version, status>>

(* R5: the value read is insufficient -> rejected. *)
Reject(o) ==
  /\ status[o] = "new" /\ pc[o] = "read"
  /\ readRem[o] < Qty[o]
  /\ status' = [status EXCEPT ![o] = "rejected"]
  /\ pc' = [pc EXCEPT ![o] = "done"]
  /\ UNCHANGED <<remaining, version, readRem, readVer>>

(* R6 step 2: compare-and-swap succeeds when the version is unchanged. *)
CasOk(o) ==
  /\ status[o] = "new" /\ pc[o] = "read"
  /\ readRem[o] >= Qty[o]
  /\ version = readVer[o]
  /\ remaining' = readRem[o] - Qty[o]
  /\ version' = version + 1
  /\ status' = [status EXCEPT ![o] = "reserved"]
  /\ pc' = [pc EXCEPT ![o] = "done"]
  /\ UNCHANGED <<readRem, readVer>>

(* R6: CAS fails on version mismatch -> go back and read again. *)
CasFail(o) ==
  /\ status[o] = "new" /\ pc[o] = "read"
  /\ readRem[o] >= Qty[o]
  /\ version # readVer[o]
  /\ pc' = [pc EXCEPT ![o] = "idle"]
  /\ UNCHANGED <<remaining, version, status, readRem, readVer>>

(* R7: payment succeeded. *)
Confirm(o) ==
  /\ status[o] = "reserved"
  /\ status' = [status EXCEPT ![o] = "sold"]
  /\ UNCHANGED <<remaining, version, pc, readRem, readVer>>

(* R7: cancel / expiry. The quantity goes back to the store            *)
(* (a single atomic update of the store that also bumps the version).  *)
Release(o) ==
  /\ status[o] \in {"reserved", "released"}   \* BUG: release twice
  /\ status' = [status EXCEPT ![o] = "released"]
  /\ remaining' = remaining + Qty[o]
  /\ version' = version + 1
  /\ UNCHANGED <<pc, readRem, readVer>>

(* All orders finished: stutter so that termination is not a deadlock. *)
Done ==
  /\ \A o \in Orders : status[o] \in Terminal
  /\ UNCHANGED vars

ReserveStep(o) == Read(o) \/ Reject(o) \/ CasOk(o) \/ CasFail(o)
FinishStep(o)  == Confirm(o) \/ Release(o)

Next == (\E o \in Orders : ReserveStep(o) \/ FinishStep(o)) \/ Done

(* R8 assumption: weak fairness per order. *)
Fairness == \A o \in Orders : WF_vars(ReserveStep(o)) /\ WF_vars(FinishStep(o))

Spec == Init /\ [][Next]_vars /\ Fairness

-----------------------------------------------------------------------------
(* R1, R2, R3: state invariants *)
R1_NoOversell    == ReservedSum + SoldSum <= Stock
R2_Conservation  == remaining + ReservedSum + SoldSum = Stock
R3_NonNegative   == remaining >= 0

(* R4: action properties *)
Allowed == {<<"new", "reserved">>, <<"new", "rejected">>,
            <<"reserved", "sold">>, <<"reserved", "released">>}

R4_Transitions ==
  [][\A o \in Orders : status'[o] # status[o] =>
                         <<status[o], status'[o]>> \in Allowed]_vars

R4_TerminalStable ==
  [][\A o \in Orders : status[o] \in Terminal => status'[o] = status[o]]_vars

(* R5: reserved only if the store had enough at that moment (the CAS     *)
(* step), and rejected only if the value read was insufficient.          *)
R5_ReserveCondition ==
  [][\A o \in Orders :
       /\ (status[o] = "new" /\ status'[o] = "reserved") =>
            /\ remaining >= Qty[o]
            /\ remaining' = remaining - Qty[o]
       /\ (status[o] = "new" /\ status'[o] = "rejected") =>
            readRem[o] < Qty[o]]_vars

(* R7: released quantity returns to the store; sold does not touch it. *)
R7_ConfirmRelease ==
  [][\A o \in Orders :
       /\ (status[o] = "reserved" /\ status'[o] = "released") =>
            remaining' = remaining + Qty[o]
       /\ (status[o] = "reserved" /\ status'[o] = "sold") =>
            remaining' = remaining]_vars

(* R7 (no double counting): remaining changes only together with a     *)
(* new->reserved or reserved->released step of some order.             *)
R7_RemainingOnlyByStatus ==
  [][remaining' # remaining =>
       \E o \in Orders :
         \/ status[o] = "new" /\ status'[o] = "reserved"
         \/ status[o] = "reserved" /\ status'[o] = "released"]_vars

(* R8: liveness under weak fairness *)
R8_Progress ==
  \A o \in Orders :
    /\ status[o] = "new" ~> status[o] \in Terminal \cup {"reserved"}
    /\ status[o] = "reserved" ~> status[o] \in {"sold", "released"}
(* Model constants (same as MCInventory) *)
MCStock == 2
MCQty   == <<1, 1, 2>>
=============================================================================
