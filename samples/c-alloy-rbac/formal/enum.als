-- 照合用の全件列挙：exec -r 0 で全インスタンス（対称性除去後）を出す
open world

one sig Oracle {
  allow: User -> Action -> Ticket,        -- target なしで許可（Assign は常に含まれない）
  allowAssign: User -> Ticket -> User     -- Assign(target) が許可
}

fact OracleDef {
  Oracle.allow = { u: User, a: Action, t: Ticket | ok[u, a, t, none] }
  Oracle.allowAssign = { u: User, t: Ticket, tg: User | ok[u, Assign, t, tg] }
}

run Enumerate {} for 4 User, 2 Team, 1 Ticket
