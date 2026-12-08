'use strict';
// Alloy 6 の `exec -t text` 出力（1 インスタンス／トレース）を解析し、impl/rbac.js の world 形式へ変換する。
// var を含むモデルでは -t json に Ticket・Live の値が出ないため、text 出力を使う。

const ROLE = { CustomerR: 'Customer', AgentR: 'Agent', AdminR: 'Admin' };

const atom = (s) => s.trim().replace(/^.*\//, '');

function parseSet(body) {
  body = body.trim();
  if (body === '') return [];
  return body.split(', ').map((tup) => tup.split('->').map(atom));
}

// 戻り値: [{ index, loop, rels: { 'Ticket<:owner': [[...]], 'skolem $X_u': [[...]], ... } }]
function parseStates(text) {
  const states = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const m = line.match(/^------State (\d+)( \(loop\))?-------$/);
    if (m) {
      cur = { index: Number(m[1]), loop: Boolean(m[2]), rels: {} };
      states.push(cur);
      continue;
    }
    if (!cur) continue;
    const eq = line.indexOf('={');
    if (eq < 0 || !line.endsWith('}')) continue;
    let name = line.slice(0, eq);
    if (/^(univ|Int|seq\/Int|String|none)$/.test(name)) continue;
    if (!name.startsWith('skolem ')) name = name.replace(/^.*\//, '');
    cur.rels[name] = parseSet(line.slice(eq + 2, -1));
  }
  if (states.length === 0) throw new Error('no state found in Alloy text output');
  return states;
}

const unary = (rels, k) => (rels[k] || []).map((t) => t[0]);
const fn = (rels, k) => new Map((rels[k] || []).map((t) => [t[0], t[t.length - 1]]));

function toWorld(rels) {
  const role = fn(rels, 'User<:role');
  const uteam = fn(rels, 'User<:team');
  const users = {};
  for (const u of unary(rels, 'User')) {
    const r = ROLE[String(role.get(u)).replace(/\$\d+$/, '')];
    if (!r) throw new Error(`unknown role for ${u}`);
    users[u] = { role: r, team: uteam.get(u) ?? null };
  }
  const owner = fn(rels, 'Ticket<:owner');
  const team = fn(rels, 'Ticket<:team');
  const status = fn(rels, 'Ticket<:status');
  const assignee = fn(rels, 'Ticket<:assignee');
  const live = rels.Live ? new Set(unary(rels, 'Live')) : null;
  const tickets = {};
  for (const t of unary(rels, 'Ticket')) {
    if (live && !live.has(t)) continue;
    tickets[t] = {
      owner: owner.get(t),
      team: team.get(t),
      status: status.get(t).replace(/\$\d+$/, ''),
      assignee: assignee.get(t) ?? null,
    };
  }
  return { users, teams: unary(rels, 'Team'), tickets };
}

function event(rels) {
  const one = (k) => { const v = rels[k] || []; return v.length ? v[0][v[0].length - 1] : null; };
  const act = one('Ev<:act');
  if (!act) return null;
  return {
    actor: one('Ev<:actor'),
    action: act.replace(/\$\d+$/, ''),
    ticket: one('Ev<:tk'),
    target: one('Ev<:tgt'),
  };
}

function skolems(rels) {
  const out = {};
  for (const [k, v] of Object.entries(rels)) {
    if (!k.startsWith('skolem ')) continue;
    const short = k.split('_').pop();
    out[short] = v.length ? v[0][0].replace(/^(View|Comment|Edit|Assign|Close|Reopen|Delete)\$\d+$/, '$1') : null;
  }
  return out;
}

function oracle(rels) {
  const allow = (rels['Oracle<:allow'] || []).map(([, u, a, t]) => `${u}|${a.replace(/\$\d+$/, '')}|${t}`);
  const allowAssign = (rels['Oracle<:allowAssign'] || []).map(([, u, t, g]) => `${u}|${t}|${g}`);
  return { allow, allowAssign };
}

module.exports = { parseStates, toWorld, event, skolems, oracle, atom };
