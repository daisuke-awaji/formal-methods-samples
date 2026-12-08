'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { runSchedule, toJsonLines, parseJsonLines } = require('../impl/scheduler');
const { OrderSystem } = require('../impl/orders');
const { NaiveOrderSystem } = require('../impl/naive');
const { InventoryStore } = require('../impl/store');
const { checkTraces } = require('./tla-trace');

const EVID = path.join(__dirname, '..', 'evidence', 'traces');
const SEEDS = Number(process.env.TRACE_SEEDS || 150);

// The same constants as the two TLC models in formal/.
const MODELS = [
  { name: 'S2', stock: 2, qty: [1, 1, 2] },
  { name: 'S3', stock: 3, qty: [1, 2, 2] },
];

// Generate traces, write them as JSON Lines, read them back, and check them
// with TLC: the round-trip makes TLC check exactly what was written.
function generateAndCheck(model, System, variant, seeds) {
  fs.mkdirSync(EVID, { recursive: true });
  const file = path.join(EVID, `${model.name}-${variant}.jsonl`);
  const lines = [];
  for (const seed of seeds) {
    const releaseProb = [0.5, 0.2, 0.8][seed % 3];
    const trace = runSchedule({ stock: model.stock, qty: model.qty, seed, System, releaseProb });
    lines.push(toJsonLines(trace.map((e) => ({ seed, ...e }))));
  }
  fs.writeFileSync(file, lines.join(''));
  const bySeed = new Map();
  for (const e of parseJsonLines(fs.readFileSync(file, 'utf8'))) {
    if (!bySeed.has(e.seed)) bySeed.set(e.seed, []);
    bySeed.get(e.seed).push(e);
  }
  const traces = seeds.map((s) => bySeed.get(s));
  const name = `Trace${model.name}${variant === 'naive' ? 'Naive' : 'Impl'}`;
  const result = checkTraces({ name, stock: model.stock, qty: model.qty, traces, keepDir: path.join(EVID, 'tlc') });
  assert.ok(result.noError, `TLC failed:\n${result.output.slice(-2000)}`);
  assert.strictEqual(result.verdicts.size, traces.length, 'TLC did not replay every trace to its end');
  return { traces, verdicts: result.verdicts, seeds };
}

const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);

for (const model of MODELS) {
  test(`trace_${model.name}_impl_satisfies_Next: ${SEEDS} seeded runs of the CAS implementation are behaviours of Inventory`, () => {
    const { traces, verdicts, seeds } = generateAndCheck(model, OrderSystem, 'impl', range(1, SEEDS));
    const failed = [];
    for (let i = 0; i < traces.length; i++) {
      const v = verdicts.get(i + 1);
      if (!v.ok || !v.finished) failed.push({ seed: seeds[i], ...v });
    }
    assert.deepStrictEqual(failed, []);
    const casFails = traces.filter((t) => t.some((e) => e.action.startsWith('CasFail'))).length;
    const releases = traces.filter((t) => t.some((e) => e.action.startsWith('Release'))).length;
    const rejects = traces.filter((t) => t.some((e) => e.action.startsWith('Reject'))).length;
    assert.ok(casFails > 0 && releases > 0 && rejects > 0, 'traces must exercise CasFail, Release and Reject');
    console.log(`# ${model.name} impl: ${traces.length} traces OK; with CasFail=${casFails} Release=${releases} Reject=${rejects}`);
  });

  test(`trace_${model.name}_naive_rejected: TLC rejects naive.js traces that contain a lost update`, () => {
    const { traces, verdicts, seeds } = generateAndCheck(model, NaiveOrderSystem, 'naive', range(1, SEEDS));
    let rejected = 0;
    for (let i = 0; i < traces.length; i++) {
      const v = verdicts.get(i + 1);
      // A naive write with a stale version is exactly where a CAS would fail.
      const stale = traces[i].findIndex((e, k) => k > 0 && /^CasOk\((\d+)\)$/.test(e.action)
        && traces[i][k - 1].state.version !== e.state.readVer[Number(e.action.match(/\d+/)[0]) - 1]);
      if (stale === -1) {
        assert.ok(v.ok, `seed ${seeds[i]}: no stale write, but TLC rejected step ${v.badStep}`);
      } else {
        assert.ok(!v.ok, `seed ${seeds[i]}: stale write at step ${stale} was accepted`);
        assert.strictEqual(v.badStep, stale, `seed ${seeds[i]}: first bad step`);
        rejected++;
      }
    }
    assert.ok(rejected > 0, 'no naive trace was rejected');
    console.log(`# ${model.name} naive: ${rejected}/${traces.length} traces rejected by TLC (all with a stale write)`);
  });
}

test('trace_handmade_lost_update_rejected: the R1/R2 counterexample schedule of NaiveWrite fails in TLC', () => {
  const run = (System) => {
    const sys = new System(2, [1, 1, 2]);
    const trace = [{ action: 'Init', state: sys.snapshot() }];
    for (const step of [() => sys.reserveRead(2), () => sys.reserveRead(1), () => sys.reserveWrite(1), () => sys.reserveWrite(2)]) {
      trace.push({ action: step(), state: sys.snapshot() });
    }
    return { sys, trace };
  };
  const naive = run(NaiveOrderSystem);
  assert.deepStrictEqual(naive.sys.status.slice(0, 2), ['reserved', 'reserved']);
  assert.strictEqual(naive.sys.store.remaining, 1, 'lost update: remaining + reserved = 3 > Stock');
  const good = run(OrderSystem);
  assert.strictEqual(good.trace[4].action, 'CasFail(2)');
  const r = checkTraces({ name: 'TraceHandmade', stock: 2, qty: [1, 1, 2], traces: [good.trace, naive.trace] });
  assert.deepStrictEqual(r.verdicts.get(1), { ok: true, badStep: 0, finished: false });
  assert.deepStrictEqual(r.verdicts.get(2), { ok: false, badStep: 4, finished: false });
});

test('trace_checker_sanity: tampered traces are rejected (wrong Init, skipped step, R7 without return)', () => {
  const base = runSchedule({ stock: 2, qty: [1, 1, 2], seed: 3, releaseProb: 1 });
  const clone = (t) => JSON.parse(JSON.stringify(t));
  const badInit = clone(base);
  badInit[0].state.remaining = 1;
  const skipped = clone(base);
  skipped.splice(2, 1);
  const noReturn = clone(base);
  const rel = noReturn.findIndex((e) => e.action.startsWith('Release'));
  assert.ok(rel > 0, 'seed 3 must release something');
  noReturn[rel].state.remaining = noReturn[rel - 1].state.remaining;
  for (let k = rel + 1; k < noReturn.length; k++) noReturn[k].state.remaining = noReturn[rel].state.remaining;
  const r = checkTraces({ name: 'TraceTampered', stock: 2, qty: [1, 1, 2], traces: [base, badInit, skipped, noReturn] });
  assert.strictEqual(r.verdicts.get(1).ok, true);
  assert.strictEqual(r.verdicts.get(2).badStep, -1);
  assert.strictEqual(r.verdicts.get(3).ok, false);
  assert.strictEqual(r.verdicts.get(4).ok, false);
  assert.strictEqual(r.verdicts.get(4).badStep, rel);
});

test('impl_determinism: the same seed gives the same JSON Lines trace', () => {
  const a = toJsonLines(runSchedule({ stock: 3, qty: [1, 2, 2], seed: 42 }));
  const b = toJsonLines(runSchedule({ stock: 3, qty: [1, 2, 2], seed: 42 }));
  const c = toJsonLines(runSchedule({ stock: 3, qty: [1, 2, 2], seed: 43 }));
  assert.strictEqual(a, b);
  assert.notStrictEqual(a, c);
});

test('impl_store_cas: compareAndSet succeeds only on the current version and bumps it', () => {
  const s = new InventoryStore(2);
  assert.deepStrictEqual(s.read(), { remaining: 2, version: 0 });
  assert.strictEqual(s.compareAndSet(1, 0), false);
  assert.deepStrictEqual(s.read(), { remaining: 2, version: 0 });
  assert.strictEqual(s.compareAndSet(0, 1), true);
  assert.deepStrictEqual(s.read(), { remaining: 1, version: 1 });
  assert.throws(() => s.compareAndSet(1, -1), RangeError);
});

test('impl_illegal_transitions: terminal states and wrong steps throw (R4)', () => {
  const sys = new OrderSystem(1, [1, 2]);
  assert.throws(() => sys.confirm(1));
  sys.reserveRead(1);
  assert.throws(() => sys.reserveRead(1));
  assert.strictEqual(sys.reserveWrite(1), 'CasOk(1)');
  assert.strictEqual(sys.release(1), 'Release(1)');
  assert.throws(() => sys.release(1));
  assert.throws(() => sys.confirm(1));
  sys.reserveRead(2);
  assert.strictEqual(sys.reserveWrite(2), 'Reject(2)');
  assert.throws(() => sys.reserveRead(2));
  assert.throws(() => new OrderSystem(1, [0]));
});
