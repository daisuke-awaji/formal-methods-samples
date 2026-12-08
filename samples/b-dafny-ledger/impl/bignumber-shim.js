'use strict';
// Minimal integer-only replacement for the `bignumber.js` package, backed by
// BigInt. The Dafny JS runtime requires('bignumber.js') to represent Dafny's
// unbounded `int`; this sample must not use external npm packages, so the
// adapter injects this shim instead. Only integer semantics are provided.

function toBig(v) {
  if (v instanceof BigNumber) return v.v;
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') {
    if (!Number.isInteger(v)) throw new RangeError(`non-integer ${v}`);
    return BigInt(v);
  }
  if (typeof v === 'string') return BigInt(v);
  throw new TypeError(`cannot convert ${typeof v} to integer`);
}

function BigNumber(v) {
  if (!(this instanceof BigNumber)) return new BigNumber(v);
  this.v = toBig(v);
}

const emod = (a, b) => {
  if (b === 0n) throw new RangeError('division by zero');
  const m = a % b;
  return m < 0n ? m + (b < 0n ? -b : b) : m;
};

const P = BigNumber.prototype;
P.plus = function (o) { return new BigNumber(this.v + toBig(o)); };
P.minus = function (o) { return new BigNumber(this.v - toBig(o)); };
P.multipliedBy = function (o) { return new BigNumber(this.v * toBig(o)); };
P.dividedToIntegerBy = function (o) {
  const a = this.v, b = toBig(o);
  if (b === 0n) throw new RangeError('division by zero');
  return new BigNumber(a / b);
};
P.mod = P.modulo = function (o) { return new BigNumber(emod(this.v, toBig(o))); };
P.exponentiatedBy = function (o) { return new BigNumber(this.v ** toBig(o)); };
P.negated = function () { return new BigNumber(-this.v); };
P.abs = function () { return new BigNumber(this.v < 0n ? -this.v : this.v); };
P.comparedTo = function (o) { const b = toBig(o); return this.v < b ? -1 : this.v > b ? 1 : 0; };
P.isEqualTo = function (o) { return this.v === toBig(o); };
P.isLessThan = function (o) { return this.v < toBig(o); };
P.isLessThanOrEqualTo = function (o) { return this.v <= toBig(o); };
P.isGreaterThan = function (o) { return this.v > toBig(o); };
P.isGreaterThanOrEqualTo = function (o) { return this.v >= toBig(o); };
P.isZero = function () { return this.v === 0n; };
P.isNegative = function () { return this.v < 0n; };
P.isPositive = function () { return this.v > 0n; };
P.isInteger = function () { return true; };
P.toNumber = function () { return Number(this.v); };
P.toFixed = P.toString = P.valueOf = P.toJSON = function () { return this.v.toString(); };
P.toBigInt = function () { return this.v; };

BigNumber.isBigNumber = (x) => x instanceof BigNumber;
BigNumber.EUCLID = 9;
BigNumber.config = (cfg) => {
  if (cfg && 'MODULO_MODE' in cfg && cfg.MODULO_MODE !== BigNumber.EUCLID) {
    throw new Error('shim supports only MODULO_MODE EUCLID');
  }
  return { MODULO_MODE: BigNumber.EUCLID };
};

module.exports = BigNumber;
