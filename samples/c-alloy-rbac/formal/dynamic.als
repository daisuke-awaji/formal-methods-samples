-- R8・R9（＋到達可能な全状態での R2・R3・R5）：Alloy 6 の時相論理による検査
open rules

sig Ticket {
  owner: one User,
  team: one Team,
  var status: one Status,
  var assignee: lone User
}

-- 存在するチケット（Delete で減る）
var sig Live in Ticket {}

-- 各遷移で「誰が・何を・どのチケットに」したかを記録する（R9 の検査用）
one sig Ev {
  var actor: lone User,
  var act: lone Action,
  var tk: lone Ticket,
  var tgt: lone User
}

pred D1[t: Ticket] {
  some t.assignee implies (t.assignee.role = AgentR and t.assignee.team = t.team)
}

pred ok[u: User, a: Action, t: Ticket, tg: set User] {
  can[u, a, t.owner, t.team, t.status, t.assignee, tg]
}

pred allowed[u: User, a: Action, t: Ticket] {
  ok[u, a, t, none] or (some tg: User | ok[u, a, t, tg])
}

-- 初期状態：データモデルの条件と D1 を満たす
fact Init {
  all t: Ticket | t.owner.role = CustomerR and D1[t]
}

-- 操作の効果（SPEC「状態の変化」）。許可された操作だけが起きる
pred step[u: User, a: Action, t: Ticket, tg: set User] {
  t in Live
  ok[u, a, t, tg]
  Ev.actor = u and Ev.act = a and Ev.tk = t and Ev.tgt = tg
  all o: Ticket - t | o.status' = o.status and o.assignee' = o.assignee
  a = Assign implies t.assignee' = tg else t.assignee' = t.assignee
  a = Assign implies (t.status = Open implies t.status' = InProgress else t.status' = t.status)
  a = Close implies t.status' = Closed
  a = Reopen implies t.status' = Open
  a not in Assign + Close + Reopen implies t.status' = t.status
  a = Delete implies Live' = Live - t else Live' = Live
}

pred stutter {
  no Ev.actor and no Ev.act and no Ev.tk and no Ev.tgt
  status' = status and assignee' = assignee and Live' = Live
}

fact Traces {
  always (stutter or (some u: User, a: Action, t: Ticket |
            step[u, a, t, none] or (some tg: User | step[u, a, t, tg])))
}

assert R8_D1Preserved {
  always all t: Live | D1[t]
}

assert R9_OnlyAdminReopens {
  always all t: Ticket |
    (t in Live and t.status = Closed and t in Live' and t.status' != Closed)
      implies (Ev.act = Reopen and Ev.tk = t and Ev.actor.role = AdminR)
}

assert R2_Reachable {
  always all u: User, a: Action, t: Live |
    (t.status = Closed and allowed[u, a, t]) implies a in View + Reopen + Delete
}

assert R3_Reachable {
  always all u: User, a: Action, t: Live |
    (u.role = AgentR and u.team != t.team) implies not allowed[u, a, t]
}

assert R5_Reachable {
  always all u: User, t: Live, tg: User |
    ok[u, Assign, t, tg] implies (tg.role = AgentR and tg.team = t.team)
}

check R8_D1Preserved for 4 User, 2 Team, 3 Ticket, 1..8 steps
check R9_OnlyAdminReopens for 4 User, 2 Team, 3 Ticket, 1..8 steps
check R2_Reachable for 4 User, 2 Team, 3 Ticket, 1..8 steps
check R3_Reachable for 4 User, 2 Team, 3 Ticket, 1..8 steps
check R5_Reachable for 4 User, 2 Team, 3 Ticket, 1..8 steps

-- 健全性：Assign → Close → Reopen → Delete の流れが実際に起こりうる（遷移が空虚でない）
run Lifecycle {
  some t: Ticket {
    t in Live and t.status = Open
    eventually (Ev.act = Assign and Ev.tk = t
      and eventually (Ev.act = Close and Ev.tk = t
        and eventually (Ev.act = Reopen and Ev.tk = t
          and eventually (Ev.act = Delete and Ev.tk = t))))
  }
} for 4 User, 2 Team, 3 Ticket, 1..8 steps

-- apply の照合用：正しい規則で起こりうるトレースを複数出し（run.sh は -r で件数を指定）、
-- 実装の apply で再生して各ステップの次状態が一致することを確かめる。
run SampleTraces {
  some t: Ticket | t in Live
  eventually Ev.act = Assign
  eventually Ev.act = Close
  eventually some (Ev.act & (Reopen + Delete))
} for 4 User, 2 Team, 2 Ticket, 1..5 steps
