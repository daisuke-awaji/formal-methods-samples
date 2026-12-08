'use strict';
// 回帰テスト：誤らせた版（formal/buggy/M1..M5）が出した反例を、正しい実装に与える。
// 反例ファイルは <変異名>__<assert 名>.txt（Alloy の -t text 出力）。既定は test/fixtures/counterexamples、
// run.sh はその回に出た反例のディレクトリを CEX に渡す。
// 合格の条件：反例の中の「誤って許可された操作」が実装では拒否される
//   （動的な反例は、トレースのどこかのステップで apply が PermissionDenied を投げる。
//    静的な反例は、skolem の (u, a, t[, tg]) を can が拒否する。R6 は誰かが Close できる）。
// さらに、実装が受け入れたステップで到達した全状態で R1..R7・D1 が破れていないことも確かめる。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { can, apply } = require('../impl/rbac');
const { parseStates, toWorld, event, skolems } = require('./lib/alloy-text');
const { allowedAny, violations } = require('./lib/impl-props');

const DIR = process.env.CEX || path.join(__dirname, 'fixtures', 'counterexamples');

const EXPECTED = {
  'M1_agent_edit_closed__R2_ClosedOnlyViewReopenDelete': 'skolem',
  'M1_agent_edit_closed__R2_Reachable': 'skolem',
  'M2_assign_no_team_check__R5_AssignTargetInTeam': 'skolem',
  'M2_assign_no_team_check__R8_D1Preserved': 'step',
  'M2_assign_no_team_check__R5_Reachable': 'skolem',
  'M3_view_assignee_cross_team__R5_AssignTargetInTeam': 'skolem',
  'M3_view_assignee_cross_team__R8_D1Preserved': 'step',
  'M3_view_assignee_cross_team__R3_Reachable': 'step',
  'M3_view_assignee_cross_team__R5_Reachable': 'skolem',
  'M4_customer_no_close__R6_SomeoneCanClose': 'r6',
  'M5_assignee_reopen__R4_DeleteReopenAdminOnly': 'skolem',
  'M5_assignee_reopen__R9_OnlyAdminReopens': 'step',
};

function skolemDenied(w, sk) {
  if (sk.tg !== undefined) return !can(w, sk.u, 'Assign', sk.t, sk.tg);
  return !allowedAny(w, sk.u, sk.a, sk.t);
}

function check(file) {
  const states = parseStates(fs.readFileSync(path.join(DIR, `${file}.txt`), 'utf8'));
  const sk = skolems(states[0].rels);
  let w = toWorld(states[0].rels);
  const reached = [w];
  let rejectedAt = -1;
  for (let i = 0; i < states.length; i++) {
    const ev = event(states[i].rels);
    if (!ev) continue;
    try {
      w = apply(w, ev.actor, ev.action, ev.ticket, ev.target);
      reached.push(w);
    } catch (e) {
      if (e.name !== 'PermissionDenied') throw e;
      rejectedAt = i;
      break;
    }
  }
  for (const r of reached) assert.deepStrictEqual(violations(r), [], `${file}: impl reached a state violating R*`);
  return { sk, w0: reached[0], rejectedAt, states };
}

for (const [name, kind] of Object.entries(EXPECTED)) {
  test(`regression ${name}: counterexample is rejected by the correct implementation`, () => {
    if (!fs.existsSync(path.join(DIR, `${name}.txt`))) {
      assert.fail(`missing counterexample ${name}.txt in ${DIR}`);
    }
    const { sk, w0, rejectedAt, states } = check(name);
    const hasEvent = states.some((s) => event(s.rels));
    assert.strictEqual(hasEvent, kind === 'step', 'counterexample shape (trace with events vs. single state)');
    if (kind === 'step') {
      assert.ok(rejectedAt >= 0, 'expected apply() to reject a step of the buggy trace');
    } else if (kind === 'r6') {
      assert.ok(sk.t, 'skolem t');
      assert.ok(Object.keys(w0.users).some((u) => can(w0, u, 'Close', sk.t)), 'someone must be able to Close');
    } else {
      assert.ok(sk.u && sk.t, 'skolem u/t');
      assert.ok(skolemDenied(w0, sk), `can() must deny ${JSON.stringify(sk)}`);
    }
  });
}
