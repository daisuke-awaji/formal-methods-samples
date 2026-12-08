'use strict';
// 照合テスト：Alloy の全件列挙（formal/enum.als の Oracle）と impl/rbac.js の can を、
// 各インスタンスの「利用者 × 操作 × チケット」と「利用者 × チケット × Assign の相手」の全組み合わせで比べる。
// ORACLE（既定: test/fixtures/oracle-1ticket.jsonl）を読む。run.sh は Ticket 3 以下の全件を渡す。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { can, ACTIONS } = require('../impl/rbac');

const ORACLE = process.env.ORACLE || path.join(__dirname, 'fixtures', 'oracle-1ticket.jsonl');
const SUMMARY = process.env.CONF_SUMMARY;

function load() {
  const lines = fs.readFileSync(ORACLE, 'utf8').split('\n').filter(Boolean);
  return lines.map((l) => JSON.parse(l));
}

const instances = load();
const byTickets = {};
for (const inst of instances) {
  const n = Object.keys(inst.world.tickets).length;
  (byTickets[n] ||= []).push(inst);
}
const total = { instances: 0, decisions: 0, allowed: 0, mismatches: 0 };

for (const n of Object.keys(byTickets).sort()) {
  test(`conformance: can() matches Alloy Oracle on all ${n}-ticket instances`, () => {
    const mism = [];
    for (const inst of byTickets[n]) {
      const w = inst.world;
      const allow = new Set(inst.allow);
      const allowAssign = new Set(inst.allowAssign);
      const users = Object.keys(w.users);
      for (const t of Object.keys(w.tickets)) {
        for (const u of users) {
          for (const a of ACTIONS) {
            const exp = allow.has(`${u}|${a}|${t}`);
            const got = can(w, u, a, t);
            total.decisions++; if (exp) total.allowed++;
            if (exp !== got) mism.push({ id: inst.id, u, a, t, exp, got });
          }
          for (const g of users) {
            const exp = allowAssign.has(`${u}|${t}|${g}`);
            const got = can(w, u, 'Assign', t, g);
            total.decisions++; if (exp) total.allowed++;
            if (exp !== got) mism.push({ id: inst.id, u, a: 'Assign', t, g, exp, got });
          }
        }
      }
      total.instances++;
    }
    total.mismatches += mism.length;
    assert.deepStrictEqual(mism.slice(0, 5), [], `${mism.length} mismatches`);
  });
}

test('conformance: oracle file is non-empty and every instance satisfies the data model', () => {
  assert.ok(instances.length > 0);
  for (const { world: w } of instances) {
    for (const u of Object.values(w.users)) assert.strictEqual(u.role === 'Agent', u.team !== null);
    for (const tk of Object.values(w.tickets)) assert.strictEqual(w.users[tk.owner].role, 'Customer');
  }
});

test.after(() => {
  if (SUMMARY) {
    fs.writeFileSync(SUMMARY, JSON.stringify({
      oracle: path.basename(ORACLE),
      byTickets: Object.fromEntries(Object.entries(byTickets).map(([k, v]) => [k, v.length])),
      ...total,
    }, null, 2) + '\n');
  }
});
