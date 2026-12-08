'use strict';

const { InventoryStore } = require('./store');

const TERMINAL = new Set(['sold', 'released', 'rejected']);

// Order processing over a shared InventoryStore. Every method performs exactly
// one atomic step (one store operation at most) so that a scheduler can
// interleave the steps of different orders. Order ids are 1-based to match
// the TLA+ model (Orders == 1..Len(Qty)).
class OrderSystem {
  constructor(stock, qty) {
    if (!Array.isArray(qty) || qty.length === 0 || !qty.every((q) => Number.isInteger(q) && q >= 1)) {
      throw new RangeError('qty must be a non-empty array of integers >= 1');
    }
    this.stock = stock;
    this.qty = qty.slice();
    this.store = new InventoryStore(stock);
    const n = qty.length;
    this.status = Array(n).fill('new');
    this.pc = Array(n).fill('idle');
    this.readRem = Array(n).fill(0);
    this.readVer = Array(n).fill(0);
  }

  get orders() {
    return this.qty.map((_, i) => i + 1);
  }

  idx(o) {
    if (!Number.isInteger(o) || o < 1 || o > this.qty.length) throw new RangeError(`unknown order ${o}`);
    return o - 1;
  }

  // reserve, step 1 (R6): read remaining and version.
  reserveRead(o) {
    const i = this.idx(o);
    this.expect(i, 'new', 'idle', 'reserveRead');
    const { remaining, version } = this.store.read();
    this.readRem[i] = remaining;
    this.readVer[i] = version;
    this.pc[i] = 'read';
    return `Read(${o})`;
  }

  // reserve, step 2 (R5, R6): reject, or compare-and-set; retry on version mismatch.
  reserveWrite(o) {
    const i = this.idx(o);
    this.expect(i, 'new', 'read', 'reserveWrite');
    if (this.readRem[i] < this.qty[i]) {
      this.status[i] = 'rejected';
      this.pc[i] = 'done';
      return `Reject(${o})`;
    }
    if (this.casReserve(i)) {
      this.status[i] = 'reserved';
      this.pc[i] = 'done';
      return `CasOk(${o})`;
    }
    this.pc[i] = 'idle';
    return `CasFail(${o})`;
  }

  casReserve(i) {
    return this.store.compareAndSet(this.readVer[i], this.readRem[i] - this.qty[i]);
  }

  // R7: payment succeeded.
  confirm(o) {
    const i = this.idx(o);
    this.expect(i, 'reserved', null, 'confirm');
    this.status[i] = 'sold';
    return `Confirm(${o})`;
  }

  // R7: cancel / expiry. read + compareAndSet within one atomic step; with the
  // cooperative scheduler nothing can interleave, so the CAS always succeeds.
  release(o) {
    const i = this.idx(o);
    this.expect(i, 'reserved', null, 'release');
    const { remaining, version } = this.store.read();
    if (!this.store.compareAndSet(version, remaining + this.qty[i])) {
      throw new Error('release: CAS failed inside an atomic step');
    }
    this.status[i] = 'released';
    return `Release(${o})`;
  }

  expect(i, status, pc, op) {
    if (this.status[i] !== status || (pc !== null && this.pc[i] !== pc)) {
      throw new Error(`${op}(${i + 1}): illegal in status=${this.status[i]} pc=${this.pc[i]}`);
    }
  }

  // Steps that order o can take now; `finish` picks confirm or release.
  nextStep(o, finish) {
    const i = this.idx(o);
    if (this.status[i] === 'new') {
      return this.pc[i] === 'idle' ? () => this.reserveRead(o) : () => this.reserveWrite(o);
    }
    if (this.status[i] === 'reserved') {
      return finish === 'release' ? () => this.release(o) : () => this.confirm(o);
    }
    return null;
  }

  allTerminal() {
    return this.status.every((s) => TERMINAL.has(s));
  }

  // State in the shape of the TLA+ variables.
  snapshot() {
    const { remaining, version } = this.store.read();
    return {
      remaining,
      version,
      status: this.status.slice(),
      pc: this.pc.slice(),
      readRem: this.readRem.slice(),
      readVer: this.readVer.slice(),
    };
  }
}

module.exports = { OrderSystem, TERMINAL };
