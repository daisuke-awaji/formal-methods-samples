'use strict';
// apply の照合：formal/dynamic.als の SampleTraces（正しい規則で起こりうるトレース）を
// impl/rbac.js の apply で再生し、各ステップの次状態が Alloy の次状態と一致することを確かめる。
// TRACES（既定: test/fixtures/traces）の SampleTraces-solution-*.txt を読む。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { can, apply } = require('../impl/rbac');
const { parseStates, toWorld, event } = require('./lib/alloy-text');

const DIR = process.env.TRACES || path.join(__dirname, 'fixtures', 'traces');
const SUMMARY = process.env.TRACE_SUMMARY;
const files = fs.readdirSync(DIR).filter((f) => /^SampleTraces-solution-\d+\.txt$/.test(f)).sort();
const total = { traces: 0, steps: 0, events: 0, byAction: {} };

test('traces: fixture directory has traces', () => assert.ok(files.length > 0));

test('traces: apply() reproduces every Alloy SampleTraces transition', () => {
  for (const f of files) {
    const states = parseStates(fs.readFileSync(path.join(DIR, f), 'utf8'));
    const loopAt = states.findIndex((s) => s.loop);
    assert.ok(loopAt >= 0, `${f}: no loop state`);
    for (let i = 0; i < states.length; i++) {
      const next = i + 1 < states.length ? i + 1 : loopAt;
      const w = toWorld(states[i].rels);
      const expected = toWorld(states[next].rels);
      const ev = event(states[i].rels);
      let got = w;
      if (ev) {
        assert.ok(can(w, ev.actor, ev.action, ev.ticket, ev.target), `${f} step ${i}: can() rejects ${JSON.stringify(ev)}`);
        got = apply(w, ev.actor, ev.action, ev.ticket, ev.target);
        total.events++;
        total.byAction[ev.action] = (total.byAction[ev.action] || 0) + 1;
      }
      assert.deepStrictEqual(got.tickets, expected.tickets, `${f} step ${i} ${JSON.stringify(ev)}`);
      total.steps++;
    }
    total.traces++;
  }
});

test('traces: apply() throws PermissionDenied and leaves world unchanged when not allowed', () => {
  const w = {
    users: { c: { role: 'Customer', team: null }, a: { role: 'Agent', team: 'T0' }, b: { role: 'Agent', team: 'T1' } },
    teams: ['T0', 'T1'],
    tickets: { k: { owner: 'c', team: 'T0', status: 'Closed', assignee: null } },
  };
  const before = JSON.stringify(w);
  assert.throws(() => apply(w, 'a', 'Reopen', 'k'), { name: 'PermissionDenied' });
  assert.throws(() => apply(w, 'c', 'Comment', 'k'), { name: 'PermissionDenied' });
  assert.strictEqual(JSON.stringify(w), before);
});

test.after(() => {
  if (SUMMARY) fs.writeFileSync(SUMMARY, JSON.stringify(total, null, 2) + '\n');
});
