'use strict';

const fs = require('node:fs');
const { OrderSystem } = require('./orders');

// mulberry32: small deterministic PRNG.
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Runs all orders to a terminal state, picking the next order (and confirm vs
// release) with a seeded PRNG. Returns the trace: one entry per state, the
// first being the initial state; entry k>0 carries the action that produced it.
function runSchedule({ stock, qty, seed, System = OrderSystem, releaseProb = 0.5, maxSteps = 10000 }) {
  const sys = new System(stock, qty);
  const rng = makeRng(seed);
  const trace = [{ step: 0, action: 'Init', state: sys.snapshot() }];
  while (!sys.allTerminal()) {
    if (trace.length > maxSteps) throw new Error(`seed ${seed}: exceeded ${maxSteps} steps`);
    const enabled = sys.orders.filter((o) => sys.nextStep(o, 'confirm') !== null);
    const o = enabled[Math.floor(rng() * enabled.length)];
    const finish = rng() < releaseProb ? 'release' : 'confirm';
    const action = sys.nextStep(o, finish)();
    trace.push({ step: trace.length, action, state: sys.snapshot() });
  }
  return trace;
}

function toJsonLines(trace) {
  return trace.map((e) => JSON.stringify(e)).join('\n') + '\n';
}

function parseJsonLines(text) {
  return text.split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l));
}

module.exports = { makeRng, runSchedule, toJsonLines, parseJsonLines };

if (require.main === module) {
  // usage: node scheduler.js <seed> <stock> <qty,qty,...> [naive] [out.jsonl]
  const [seedArg = '1', stockArg = '2', qtyArg = '1,1,2', variant = 'cas', out] = process.argv.slice(2);
  const System = variant === 'naive' ? require('./naive').NaiveOrderSystem : OrderSystem;
  const trace = runSchedule({ stock: Number(stockArg), qty: qtyArg.split(',').map(Number), seed: Number(seedArg), System });
  const text = toJsonLines(trace);
  if (out) fs.writeFileSync(out, text);
  else process.stdout.write(text);
}
