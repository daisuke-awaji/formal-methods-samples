'use strict';
// Naive reference model written directly from SPEC.md, using only an array
// and a Map. It is intentionally independent of the Dafny code.

const MIN = 1;
const MAX = 1000000;

class RefLedger {
  constructor(n) {
    this.n = n;
    this.bal = new Map();
    for (let i = 0; i < n; i++) this.bal.set(i, 0);
    this.hist = [];
  }
  validId(id) { return Number.isInteger(id) && id >= 0 && id < this.n; }
  validAmount(a) { return Number.isInteger(a) && a >= MIN && a <= MAX; }
  append(kind, from, to, amount) {
    this.hist.push({ seq: this.hist.length + 1, kind, from, to, amount });
  }
  deposit(id, amount) {
    if (!this.validId(id)) return 'InvalidAccount';
    if (!this.validAmount(amount)) return 'InvalidAmount';
    this.bal.set(id, this.bal.get(id) + amount);
    this.append('Deposit', id, id, amount);
    return 'Ok';
  }
  withdraw(id, amount) {
    if (!this.validId(id)) return 'InvalidAccount';
    if (!this.validAmount(amount)) return 'InvalidAmount';
    if (this.bal.get(id) < amount) return 'InsufficientFunds';
    this.bal.set(id, this.bal.get(id) - amount);
    this.append('Withdraw', id, id, amount);
    return 'Ok';
  }
  transfer(from, to, amount) {
    if (!this.validId(from) || !this.validId(to)) return 'InvalidAccount';
    if (from === to) return 'SameAccount';
    if (!this.validAmount(amount)) return 'InvalidAmount';
    if (this.bal.get(from) < amount) return 'InsufficientFunds';
    this.bal.set(from, this.bal.get(from) - amount);
    this.bal.set(to, this.bal.get(to) + amount);
    this.append('Transfer', from, to, amount);
    return 'Ok';
  }
  findFirstAtOrAfter(s) {
    for (let i = 0; i < this.hist.length; i++) if (this.hist[i].seq >= s) return i;
    return this.hist.length;
  }
  balances() { return Array.from({ length: this.n }, (_, i) => this.bal.get(i)); }
  history() { return this.hist.map((r) => ({ ...r })); }
}

module.exports = { RefLedger, MIN, MAX };
