-- R1..R7：静的な安全性の検査
open world

assert R1_CustomerOnlyOwn {
  all u: User, a: Action, t: Ticket |
    (u.role = CustomerR and t.owner != u) implies not allowed[u, a, t]
}

assert R2_ClosedOnlyViewReopenDelete {
  all u: User, a: Action, t: Ticket |
    (t.status = Closed and allowed[u, a, t]) implies a in View + Reopen + Delete
}

assert R3_AgentOnlyOwnTeam {
  all u: User, a: Action, t: Ticket |
    (u.role = AgentR and u.team != t.team) implies not allowed[u, a, t]
}

assert R4_DeleteReopenAdminOnly {
  all u: User, a: Delete + Reopen, t: Ticket |
    allowed[u, a, t] implies u.role = AdminR
}

assert R5_AssignTargetInTeam {
  all u: User, t: Ticket, tg: User |
    ok[u, Assign, t, tg] implies (tg.role = AgentR and tg.team = t.team)
}

assert R6_SomeoneCanClose {
  all t: Ticket | t.status != Closed implies (some u: User | allowed[u, Close, t])
}

assert R7_EditorIsOwnerAssigneeOrAdmin {
  all u: User, t: Ticket |
    allowed[u, Edit, t] implies (u = t.owner or u in t.assignee or u.role = AdminR)
}

check R1_CustomerOnlyOwn for 4 User, 2 Team, 3 Ticket
check R2_ClosedOnlyViewReopenDelete for 4 User, 2 Team, 3 Ticket
check R3_AgentOnlyOwnTeam for 4 User, 2 Team, 3 Ticket
check R4_DeleteReopenAdminOnly for 4 User, 2 Team, 3 Ticket
check R5_AssignTargetInTeam for 4 User, 2 Team, 3 Ticket
check R6_SomeoneCanClose for 4 User, 2 Team, 3 Ticket
check R7_EditorIsOwnerAssigneeOrAdmin for 4 User, 2 Team, 3 Ticket

-- 健全性：規則が空虚でない（各役割が何かを許可される世界がある）
run Sanity {
  some u: User, t: Ticket | u.role = AgentR and allowed[u, Assign, t]
  some u: User, t: Ticket | u.role = CustomerR and allowed[u, Edit, t]
  some u: User, t: Ticket | u.role = AdminR and allowed[u, Reopen, t]
} for 4 User, 2 Team, 3 Ticket
