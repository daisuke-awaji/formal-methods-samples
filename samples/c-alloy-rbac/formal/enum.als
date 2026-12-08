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

-- run.sh は既定で Enumerate（Ticket 3 以下）を -r 0 -t text で全件出す。
-- 小さい範囲の確認用に Enumerate2（Ticket 2 以下）と Enumerate1（Ticket ちょうど 1）も置く。
run Enumerate {} for 4 User, 2 Team, 3 Ticket
run Enumerate2 {} for 4 User, 2 Team, 2 Ticket
run Enumerate1 {} for 4 User, 2 Team, exactly 1 Ticket
