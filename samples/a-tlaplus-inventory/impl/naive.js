'use strict';

const { OrderSystem } = require('./orders');

// Intentionally wrong: writes back readRem - qty without checking the version
// (lost update). The write still bumps the version so the store stays usable.
class NaiveOrderSystem extends OrderSystem {
  casReserve(i) {
    const { version } = this.store.read();
    return this.store.compareAndSet(version, this.readRem[i] - this.qty[i]);
  }
}

module.exports = { NaiveOrderSystem };
