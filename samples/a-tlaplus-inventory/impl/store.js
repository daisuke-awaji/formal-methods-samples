'use strict';

class InventoryStore {
  constructor(stock) {
    if (!Number.isInteger(stock) || stock < 1) throw new RangeError('stock must be an integer >= 1');
    this.remaining = stock;
    this.version = 0;
  }

  read() {
    return { remaining: this.remaining, version: this.version };
  }

  compareAndSet(expectedVersion, newRemaining) {
    if (expectedVersion !== this.version) return false;
    if (!Number.isInteger(newRemaining) || newRemaining < 0) {
      throw new RangeError('remaining must be an integer >= 0');
    }
    this.remaining = newRemaining;
    this.version += 1;
    return true;
  }
}

module.exports = { InventoryStore };
