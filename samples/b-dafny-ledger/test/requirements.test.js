'use strict';
// One or more example tests per requirement R1..R11, run against the
// Dafny-generated code through impl/ledger.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { Ledger } = require('../impl/ledger.js');

const MAX = 1000000;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

function funded(n, amounts) {
  const l = new Ledger(n);
  amounts.forEach((a, i) => { if (a > 0) assert.equal(l.deposit(i, a), 'Ok'); });
  return l;
}

function snapshot(l) {
  return { bal: l.balances(), hist: l.history() };
}

test('R1 deposit: valid id and amount increases balance', () => {
  const l = new Ledger(2);
  assert.equal(l.deposit(1, 500), 'Ok');
  assert.deepEqual(l.balances(), [0, 500]);
  assert.equal(l.deposit(1, 1), 'Ok');
  assert.equal(l.deposit(1, MAX), 'Ok');
  assert.equal(l.balance(1), 500 + 1 + MAX);
});

test('R2 withdraw: succeeds when balance >= amount (exact balance included)', () => {
  const l = funded(1, [300]);
  assert.equal(l.withdraw(0, 100), 'Ok');
  assert.equal(l.balance(0), 200);
  assert.equal(l.withdraw(0, 200), 'Ok');
  assert.equal(l.balance(0), 0);
});

test('R2 withdraw: InsufficientFunds when balance < amount', () => {
  const l = funded(1, [50]);
  assert.equal(l.withdraw(0, 51), 'InsufficientFunds');
  assert.equal(l.balance(0), 50);
});

test('R3 transfer: moves amount between distinct accounts', () => {
  const l = funded(3, [100]);
  assert.equal(l.transfer(0, 2, 100), 'Ok');
  assert.deepEqual(l.balances(), [0, 0, 100]);
});

test('R3 transfer: from = to fails with SameAccount', () => {
  const l = funded(2, [100]);
  assert.equal(l.transfer(0, 0, 10), 'SameAccount');
  assert.deepEqual(l.balances(), [100, 0]);
});

test('R3 transfer: InsufficientFunds when from balance < amount', () => {
  const l = funded(2, [10]);
  assert.equal(l.transfer(0, 1, 11), 'InsufficientFunds');
});

test('R4 failures change neither balances nor history', () => {
  const l = funded(2, [100, 5]);
  const before = snapshot(l);
  const failures = [
    ['deposit', -1, 10], ['deposit', 2, 10], ['deposit', 0, 0], ['deposit', 0, MAX + 1],
    ['withdraw', 5, 1], ['withdraw', 1, 6], ['withdraw', 0, 0],
    ['transfer', 0, 9, 1], ['transfer', 1, 1, 1], ['transfer', 0, 1, -3], ['transfer', 1, 0, 6],
  ];
  for (const [op, ...args] of failures) {
    assert.notEqual(l[op](...args), 'Ok', `${op}(${args}) should fail`);
    assert.deepEqual(snapshot(l), before, `${op}(${args}) changed state`);
  }
});

test('R5 balances never go negative', () => {
  const l = funded(2, [3]);
  for (let i = 0; i < 5; i++) { l.withdraw(0, 1); l.transfer(0, 1, 1); l.withdraw(1, 2); }
  for (const b of l.balances()) assert.ok(b >= 0);
  assert.equal(l.withdraw(0, 1), 'InsufficientFunds');
});

test('R6 total: transfer preserves it, deposit adds, withdraw subtracts', () => {
  const l = funded(3, [100, 50]);
  const t0 = sum(l.balances());
  assert.equal(l.transfer(0, 2, 70), 'Ok');
  assert.equal(sum(l.balances()), t0);
  assert.equal(l.deposit(1, 9), 'Ok');
  assert.equal(sum(l.balances()), t0 + 9);
  assert.equal(l.withdraw(2, 20), 'Ok');
  assert.equal(sum(l.balances()), t0 + 9 - 20);
});

test('R7 accounts not involved are untouched', () => {
  const l = funded(4, [10, 20, 30, 40]);
  l.transfer(0, 3, 5);
  assert.deepEqual([l.balance(1), l.balance(2)], [20, 30]);
  l.deposit(1, 1);
  assert.deepEqual([l.balance(0), l.balance(2), l.balance(3)], [5, 30, 45]);
  l.withdraw(2, 30);
  assert.deepEqual([l.balance(0), l.balance(1), l.balance(3)], [5, 21, 45]);
});

test('R8 balances equal replay of history from zero', () => {
  const l = funded(3, [100, 40]);
  l.transfer(0, 1, 30); l.withdraw(1, 50); l.transfer(1, 2, 20); l.withdraw(2, 99); l.deposit(2, 7);
  const replay = [0, 0, 0];
  for (const r of l.history()) {
    if (r.kind === 'Deposit') replay[r.to] += r.amount;
    else if (r.kind === 'Withdraw') replay[r.from] -= r.amount;
    else { replay[r.from] -= r.amount; replay[r.to] += r.amount; }
  }
  assert.deepEqual(l.balances(), replay);
});

test('R9 history is append-only with gapless seq 1,2,3,...', () => {
  const l = new Ledger(2);
  l.deposit(0, 10);
  const h1 = l.history();
  l.withdraw(0, 99);
  assert.deepEqual(l.history(), h1, 'failure appends nothing');
  l.transfer(0, 1, 4);
  const h2 = l.history();
  assert.equal(h2.length, 2);
  assert.deepEqual(h2.slice(0, 1), h1);
  assert.deepEqual(h2[1], { seq: 2, kind: 'Transfer', from: 0, to: 1, amount: 4 });
  l.withdraw(1, 4);
  assert.deepEqual(l.history().map((r) => r.seq), [1, 2, 3]);
});

test('R10 FindFirstAtOrAfter: empty history returns 0', () => {
  const l = new Ledger(1);
  assert.equal(l.findFirstAtOrAfter(1), 0);
  assert.equal(l.findFirstAtOrAfter(-5), 0);
});

test('R10 FindFirstAtOrAfter: boundaries and split property', () => {
  const l = new Ledger(1);
  for (let i = 0; i < 9; i++) l.deposit(0, 1);
  const h = l.history();
  for (let s = -2; s <= 12; s++) {
    const p = l.findFirstAtOrAfter(s);
    assert.ok(p >= 0 && p <= h.length);
    h.slice(0, p).forEach((r) => assert.ok(r.seq < s));
    h.slice(p).forEach((r) => assert.ok(r.seq >= s));
  }
  assert.equal(l.findFirstAtOrAfter(1), 0);
  assert.equal(l.findFirstAtOrAfter(9), 8);
  assert.equal(l.findFirstAtOrAfter(10), 9);
});

test('R11 error priority: InvalidAccount > SameAccount > InvalidAmount > InsufficientFunds', () => {
  const l = new Ledger(2);
  assert.equal(l.transfer(5, 5, 0), 'InvalidAccount');
  assert.equal(l.transfer(0, 7, 0), 'InvalidAccount');
  assert.equal(l.transfer(1, 1, 0), 'SameAccount');
  assert.equal(l.transfer(1, 1, MAX + 1), 'SameAccount');
  assert.equal(l.transfer(0, 1, 0), 'InvalidAmount');
  assert.equal(l.transfer(0, 1, MAX + 1), 'InvalidAmount');
  assert.equal(l.transfer(0, 1, MAX), 'InsufficientFunds');
  assert.equal(l.withdraw(-1, 0), 'InvalidAccount');
  assert.equal(l.withdraw(0, 0), 'InvalidAmount');
  assert.equal(l.withdraw(0, 1), 'InsufficientFunds');
  assert.equal(l.deposit(2, -1), 'InvalidAccount');
  assert.equal(l.deposit(0, -1), 'InvalidAmount');
});
