'use strict';
// 実装の can を使って、SPEC の R* を 1 つの world 上で評価する補助関数（回帰テスト用）。
const { can, ACTIONS } = require('../../impl/rbac');

function allowedAny(world, u, a, t) {
  if (a !== 'Assign') return can(world, u, a, t);
  return Object.keys(world.users).some((g) => can(world, u, a, t, g));
}

function d1(world, t) {
  const tk = world.tickets[t];
  if (tk.assignee == null) return true;
  const g = world.users[tk.assignee];
  return Boolean(g) && g.role === 'Agent' && g.team === tk.team;
}

// R1..R7 を world 上で評価し、破れている要件の一覧を返す
function violations(world) {
  const out = [];
  const users = Object.keys(world.users);
  for (const t of Object.keys(world.tickets)) {
    const tk = world.tickets[t];
    if (!d1(world, t)) out.push(`D1 ${t}`);
    for (const u of users) {
      const usr = world.users[u];
      for (const a of ACTIONS) {
        const ok = allowedAny(world, u, a, t);
        if (!ok) continue;
        if (usr.role === 'Customer' && tk.owner !== u) out.push(`R1 ${u} ${a} ${t}`);
        if (tk.status === 'Closed' && !['View', 'Reopen', 'Delete'].includes(a)) out.push(`R2 ${u} ${a} ${t}`);
        if (usr.role === 'Agent' && usr.team !== tk.team) out.push(`R3 ${u} ${a} ${t}`);
        if ((a === 'Delete' || a === 'Reopen') && usr.role !== 'Admin') out.push(`R4 ${u} ${a} ${t}`);
        if (a === 'Edit' && !(u === tk.owner || u === tk.assignee || usr.role === 'Admin')) out.push(`R7 ${u} ${t}`);
      }
      for (const g of users) {
        if (can(world, u, 'Assign', t, g)) {
          const tg = world.users[g];
          if (!(tg.role === 'Agent' && tg.team === tk.team)) out.push(`R5 ${u} ${t} ${g}`);
        }
      }
    }
    if (tk.status !== 'Closed' && !users.some((u) => can(world, u, 'Close', t))) out.push(`R6 ${t}`);
  }
  return out;
}

module.exports = { allowedAny, d1, violations };
