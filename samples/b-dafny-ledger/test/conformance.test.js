'use strict';
// Random differential test: the same seeded operation sequences are applied to
// the Dafny-generated ledger (via impl/ledger.js) and to the naive reference
// model; results, balances and history must agree after every step.

const test = require('node:test');
const assert = require('node:assert/strict');
const { Ledger } = require('../impl/ledger.js');
const { RefLedger, MAX } = require('./reference.js');

const SEED = Number(process.env.LEDGER_SEED || 20261208);
const SEQUENCES = Number(process.env.LEDGER_SEQUENCES || 1200);
const BATCH = 100;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function genId(rnd, n) {
  const r = rnd();
  if (r < 0.08) return -1 - Math.floor(rnd() * 3);
  if (r < 0.16) return n + Math.floor(rnd() * 3);
  return Math.floor(rnd() * n);
}

const EDGE_AMOUNTS = [-1, 0, 1, 2, MAX - 1, MAX, MAX + 1];
function genAmount(rnd) {
  const r = rnd();
  if (r < 0.3) return EDGE_AMOUNTS[Math.floor(rnd() * EDGE_AMOUNTS.length)];
  if (r < 0.8) return 1 + Math.floor(rnd() * 200);
  return 1 + Math.floor(rnd() * MAX);
}

function genOp(rnd, n) {
  const r = rnd();
  if (r < 0.35) return ['deposit', genId(rnd, n), genAmount(rnd)];
  if (r < 0.6) return ['withdraw', genId(rnd, n), genAmount(rnd)];
  const from = genId(rnd, n);
  const to = rnd() < 0.2 ? from : genId(rnd, n);
  return ['transfer', from, to, genAmount(rnd)];
}

const stats = { sequences: 0, ops: 0, results: {} };

function runSequence(seed) {
  const rnd = mulberry32(seed);
  const n = 1 + Math.floor(rnd() * 4);
  const len = 1 + Math.floor(rnd() * 40);
  const impl = new Ledger(n);
  const ref = new RefLedger(n);
  const trace = [];
  for (let k = 0; k < len; k++) {
    const [name, ...args] = genOp(rnd, n);
    trace.push(`${name}(${args.join(',')})`);
    const ctx = () => `seed=${seed} n=${n} trace=${trace.join(' ')}`;
    const got = impl[name](...args);
    const want = ref[name](...args);
    assert.equal(got, want, `result mismatch: ${ctx()}`);
    assert.deepEqual(impl.balances(), ref.balances(), `balance mismatch: ${ctx()}`);
    assert.deepEqual(impl.history(), ref.history(), `history mismatch: ${ctx()}`);
    stats.ops++;
    stats.results[got] = (stats.results[got] || 0) + 1;
  }
  const hlen = ref.history().length;
  for (let s = -1; s <= hlen + 2; s++) {
    assert.equal(impl.findFirstAtOrAfter(s), ref.findFirstAtOrAfter(s), `search mismatch s=${s} seed=${seed}`);
  }
  stats.sequences++;
}

for (let b = 0; b < SEQUENCES; b += BATCH) {
  const end = Math.min(b + BATCH, SEQUENCES);
  test(`differential: sequences ${b}..${end - 1} (seed ${SEED})`, () => {
    for (let i = b; i < end; i++) runSequence(SEED + i);
  });
}

test('differential: every result kind was exercised', () => {
  assert.equal(stats.sequences, SEQUENCES);
  for (const r of ['Ok', 'InvalidAccount', 'SameAccount', 'InvalidAmount', 'InsufficientFunds']) {
    assert.ok(stats.results[r] > 0, `random generator never produced ${r}`);
  }
  console.log(`# differential-stats ${JSON.stringify(stats)}`);
});
