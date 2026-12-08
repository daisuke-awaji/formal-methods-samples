module rules
-- MUTANT M3_view_assignee_cross_team: 担当者は assignee なら他チームでも閲覧可 ＋ 管理者の Assign で target のチームを確かめない（期待: 到達状態での R3 の反例）
-- SPEC C「データモデル」「権限の規則」(P1..P3) を書き下した権限規則。
-- run.sh は変異の検証時にこのファイルだけを formal/buggy/<M>.als と差し替える。

abstract sig Role {}
one sig CustomerR, AgentR, AdminR extends Role {}

abstract sig Status {}
one sig Open, InProgress, Closed extends Status {}

abstract sig Action {}
one sig View, Comment, Edit, Assign, Close, Reopen, Delete extends Action {}

sig Team {}

sig User {
  role: one Role,
  team: lone Team
}

-- データモデル：Agent はちょうど 1 チーム、Customer と Admin はチームなし
fact UserTeam {
  all u: User | u.role = AgentR iff one u.team
}

-- P1 顧客
pred customerCan[u: User, a: Action, own: User, st: Status] {
  u.role = CustomerR
  u = own
  a = View
    or (a in Comment + Close and st != Closed)
    or (a = Edit and st = Open)
}

-- P2 担当者
pred agentCan[u: User, a: Action, tm: Team, st: Status, asg: set User, tg: set User] {
  u.role = AgentR
  -- MUTANT: 閲覧は「自分のチーム、または自分が assignee」
  (u.team = tm or u in asg)
  (u.team != tm implies a = View)
  a = View
    or (a = Comment and st != Closed)
    or (a = Assign and st != Closed and tg.role = AgentR and tg.team = u.team)
    or (a in Edit + Close and u in asg and st != Closed)
}

-- P3 管理者
pred adminCan[u: User, a: Action, tm: Team, st: Status, tg: set User] {
  u.role = AdminR
  a in View + Delete
    or (a in Comment + Edit + Close and st != Closed)
    or (a = Assign and st != Closed and tg.role = AgentR) -- MUTANT: 管理者は他チームの担当者も assignee にできる
    or (a = Reopen and st = Closed)
}

-- can：Assign はちょうど 1 人の target を取り、それ以外の操作は target を取らない
pred can[u: User, a: Action, own: User, tm: Team, st: Status, asg: set User, tg: set User] {
  (a = Assign implies one tg else no tg)
  customerCan[u, a, own, st] or agentCan[u, a, tm, st, asg, tg] or adminCan[u, a, tm, st, tg]
}
