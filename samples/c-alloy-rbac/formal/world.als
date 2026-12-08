module world
-- 静的な世界（ある一時点のスナップショット）
open rules

sig Ticket {
  owner: one User,
  team: one Team,
  status: one Status,
  assignee: lone User
}

pred D1[t: Ticket] {
  some t.assignee implies (t.assignee.role = AgentR and t.assignee.team = t.team)
}

fact TicketShape {
  all t: Ticket | t.owner.role = CustomerR and D1[t]
}

pred ok[u: User, a: Action, t: Ticket, tg: set User] {
  can[u, a, t.owner, t.team, t.status, t.assignee, tg]
}

-- target の有無を問わず、何らかの形で許可される
pred allowed[u: User, a: Action, t: Ticket] {
  ok[u, a, t, none] or (some tg: User | ok[u, a, t, tg])
}
