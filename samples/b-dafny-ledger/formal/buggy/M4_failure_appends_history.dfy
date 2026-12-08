// MUTANT M4_failure_appends_history: failed Transfer still appends a history record (expect R4 failure)
// SPEC B: account ledger. Requirements R1..R11 are written as Valid() and
// as postconditions. Tags like [R6] mark where each requirement lives.

module LedgerSpec {

  const MinAmount: int := 1
  const MaxAmount: int := 1000000

  datatype Kind = Deposit | Withdraw | Transfer

  // Deposit: from = to = id. Withdraw: from = to = id. Transfer: from -> to.
  datatype Record = Record(seqNo: int, kind: Kind, from: int, to: int, amount: int)

  datatype Result = Ok | InvalidAccount | SameAccount | InvalidAmount | InsufficientFunds

  predicate ValidAmount(amount: int) {
    MinAmount <= amount <= MaxAmount
  }

  // Effect of one record on the balance of account a.
  function Effect(r: Record, a: int): int {
    match r.kind
    case Deposit => if r.to == a then r.amount else 0
    case Withdraw => if r.from == a then -r.amount else 0
    case Transfer =>
      (if r.to == a then r.amount else 0) - (if r.from == a then r.amount else 0)
  }

  // [R8] Balance of account a obtained by replaying history h from 0.
  ghost function Replay(h: seq<Record>, a: int): int {
    if |h| == 0 then 0 else Replay(h[..|h| - 1], a) + Effect(h[|h| - 1], a)
  }

  lemma ReplayAppend(h: seq<Record>, r: Record, a: int)
    ensures Replay(h + [r], a) == Replay(h, a) + Effect(r, a)
  {
    assert (h + [r])[..|h|] == h;
  }

  // [R6] Sum of all balances.
  ghost function Sum(s: seq<int>): int {
    if |s| == 0 then 0 else s[0] + Sum(s[1..])
  }

  lemma SumUpdate(s: seq<int>, i: int, v: int)
    requires 0 <= i < |s|
    ensures Sum(s[i := v]) == Sum(s) - s[i] + v
  {
    if i > 0 {
      assert s[i := v][1..] == s[1..][i - 1 := v];
      SumUpdate(s[1..], i - 1, v);
    } else {
      assert s[i := v][1..] == s[1..];
    }
  }

  class Ledger {
    const n: int
    var bal: seq<int>
    var hist: seq<Record>

    predicate ValidId(id: int) {
      0 <= id < n
    }

    // [R9] history is ordered by seq (used by the binary search).
    ghost predicate SortedBySeq()
      reads this
    {
      forall i, j :: 0 <= i < j < |hist| ==> hist[i].seqNo < hist[j].seqNo
    }

    ghost predicate Valid()
      reads this
    {
      && n >= 1
      && |bal| == n
      // [R5] no negative balance
      && (forall i :: 0 <= i < n ==> bal[i] >= 0)
      // [R8] balances agree with the history
      && (forall i :: 0 <= i < n ==> bal[i] == Replay(hist, i))
      // [R9] seq is 1, 2, 3, ... without gaps
      && (forall k :: 0 <= k < |hist| ==> hist[k].seqNo == k + 1)
    }

    lemma ValidSorted()
      requires Valid()
      ensures SortedBySeq()
    {
    }

    constructor (accounts: int)
      requires accounts >= 1
      ensures Valid()
      ensures n == accounts
      ensures bal == seq(accounts, _ => 0)
      ensures hist == []
    {
      n := accounts;
      bal := seq(accounts, _ => 0);
      hist := [];
    }

    method GetBalance(id: int) returns (b: int)
      requires Valid()
      requires ValidId(id)
      ensures b == bal[id]
    {
      b := bal[id];
    }

    method HistoryLength() returns (len: int)
      ensures len == |hist|
    {
      len := |hist|;
    }

    method GetRecord(k: int) returns (r: Record)
      requires 0 <= k < |hist|
      ensures r == hist[k]
    {
      r := hist[k];
    }

    method Deposit(id: int, amount: int) returns (r: Result)
      requires Valid()
      modifies this
      ensures Valid()
      // [R11] error priority
      ensures !ValidId(id) ==> r == InvalidAccount
      ensures ValidId(id) && !ValidAmount(amount) ==> r == InvalidAmount
      // [R1] success condition and effect
      ensures ValidId(id) && ValidAmount(amount) ==> r == Ok
      ensures r == Ok ==> bal == old(bal)[id := old(bal)[id] + amount]
      // [R6] deposit increases the total by amount
      ensures r == Ok ==> Sum(bal) == Sum(old(bal)) + amount
      // [R9] append exactly one record
      ensures r == Ok ==> hist == old(hist) + [Record(|old(hist)| + 1, Kind.Deposit, id, id, amount)]
      // [R4] failure changes nothing
      ensures r != Ok ==> bal == old(bal) && hist == old(hist)
      // [R7] other accounts are untouched
      ensures forall i :: 0 <= i < n && i != id ==> bal[i] == old(bal)[i]
    {
      if !ValidId(id) {
        return InvalidAccount;
      }
      if !ValidAmount(amount) {
        return InvalidAmount;
      }
      var rec := Record(|hist| + 1, Kind.Deposit, id, id, amount);
      SumUpdate(bal, id, bal[id] + amount);
      forall i | 0 <= i < n
        ensures Replay(hist + [rec], i) == bal[id := bal[id] + amount][i]
      {
        ReplayAppend(hist, rec, i);
      }
      bal := bal[id := bal[id] + amount];
      hist := hist + [rec];
      r := Ok;
    }

    method Withdraw(id: int, amount: int) returns (r: Result)
      requires Valid()
      modifies this
      ensures Valid()
      // [R11] error priority
      ensures !ValidId(id) ==> r == InvalidAccount
      ensures ValidId(id) && !ValidAmount(amount) ==> r == InvalidAmount
      ensures ValidId(id) && ValidAmount(amount) && old(bal)[id] < amount ==> r == InsufficientFunds
      // [R2] success condition and effect
      ensures ValidId(id) && ValidAmount(amount) && old(bal)[id] >= amount ==> r == Ok
      ensures r == Ok ==> bal == old(bal)[id := old(bal)[id] - amount]
      // [R6] withdrawal decreases the total by amount
      ensures r == Ok ==> Sum(bal) == Sum(old(bal)) - amount
      // [R9] append exactly one record
      ensures r == Ok ==> hist == old(hist) + [Record(|old(hist)| + 1, Kind.Withdraw, id, id, amount)]
      // [R4] failure changes nothing
      ensures r != Ok ==> bal == old(bal) && hist == old(hist)
      // [R7] other accounts are untouched
      ensures forall i :: 0 <= i < n && i != id ==> bal[i] == old(bal)[i]
    {
      if !ValidId(id) {
        return InvalidAccount;
      }
      if !ValidAmount(amount) {
        return InvalidAmount;
      }
      if bal[id] < amount {
        return InsufficientFunds;
      }
      var rec := Record(|hist| + 1, Kind.Withdraw, id, id, amount);
      SumUpdate(bal, id, bal[id] - amount);
      forall i | 0 <= i < n
        ensures Replay(hist + [rec], i) == bal[id := bal[id] - amount][i]
      {
        ReplayAppend(hist, rec, i);
      }
      bal := bal[id := bal[id] - amount];
      hist := hist + [rec];
      r := Ok;
    }

    method Transfer(from: int, to: int, amount: int) returns (r: Result)
      requires Valid()
      modifies this
      ensures Valid()
      // [R11] error priority
      ensures !(ValidId(from) && ValidId(to)) ==> r == InvalidAccount
      ensures ValidId(from) && ValidId(to) && from == to ==> r == SameAccount
      ensures ValidId(from) && ValidId(to) && from != to && !ValidAmount(amount) ==> r == InvalidAmount
      ensures (ValidId(from) && ValidId(to) && from != to && ValidAmount(amount)
               && old(bal)[from] < amount) ==> r == InsufficientFunds
      // [R3] success condition and effect
      ensures (ValidId(from) && ValidId(to) && from != to && ValidAmount(amount)
               && old(bal)[from] >= amount) ==> r == Ok
      ensures r == Ok ==> bal == old(bal)[from := old(bal)[from] - amount][to := old(bal)[to] + amount]
      // [R6] transfer preserves the total
      ensures r == Ok ==> Sum(bal) == Sum(old(bal))
      // [R9] append exactly one record
      ensures r == Ok ==> hist == old(hist) + [Record(|old(hist)| + 1, Kind.Transfer, from, to, amount)]
      // [R4] failure changes nothing
      ensures r != Ok ==> bal == old(bal) && hist == old(hist)
      // [R7] other accounts are untouched
      ensures forall i :: 0 <= i < n && i != from && i != to ==> bal[i] == old(bal)[i]
    {
      if !ValidId(from) || !ValidId(to) {
        return InvalidAccount;
      }
      if from == to {
        return SameAccount;
      }
      if !ValidAmount(amount) {
        return InvalidAmount;
      }
      if bal[from] < amount {
        hist := hist + [Record(|hist| + 1, Kind.Transfer, from, to, amount)];
        return InsufficientFunds;
      }
      var rec := Record(|hist| + 1, Kind.Transfer, from, to, amount);
      var b1 := bal[from := bal[from] - amount];
      var b2 := b1[to := b1[to] + amount];
      SumUpdate(bal, from, bal[from] - amount);
      SumUpdate(b1, to, b1[to] + amount);
      forall i | 0 <= i < n
        ensures Replay(hist + [rec], i) == b2[i]
      {
        ReplayAppend(hist, rec, i);
      }
      bal := b2;
      hist := hist + [rec];
      r := Ok;
    }

    // [R10] binary search: first position whose seq >= s, or |hist|.
    method FindFirstAtOrAfter(s: int) returns (pos: int)
      requires Valid()
      ensures 0 <= pos <= |hist|
      ensures forall k :: 0 <= k < pos ==> hist[k].seqNo < s
      ensures forall k :: pos <= k < |hist| ==> hist[k].seqNo >= s
    {
      ValidSorted();
      var lo, hi := 0, |hist|;
      while lo < hi
        invariant 0 <= lo <= hi <= |hist|
        invariant forall k :: 0 <= k < lo ==> hist[k].seqNo < s
        invariant forall k :: hi <= k < |hist| ==> hist[k].seqNo >= s
        decreases hi - lo
      {
        var mid := lo + (hi - lo) / 2;
        if hist[mid].seqNo < s {
          lo := mid + 1;
        } else {
          hi := mid;
        }
      }
      pos := lo;
    }
  }
}
