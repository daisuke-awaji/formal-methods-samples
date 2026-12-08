'use strict';
// Thin adapter over the Dafny-generated code in ./generated/Ledger.js.
// It only converts between Dafny values (BigNumber, datatypes) and plain
// JavaScript values (number, string). No business logic lives here.

const fs = require('node:fs');
const path = require('node:path');
const BigNumber = require('./bignumber-shim.js');

const GENERATED = path.join(__dirname, 'generated', 'Ledger.js');

function loadGenerated() {
  const src = fs.readFileSync(GENERATED, 'utf8');
  const localRequire = (name) => {
    if (name === 'bignumber.js') return BigNumber;
    throw new Error(`generated code requires unexpected module: ${name}`);
  };
  // The generated file declares `let LedgerSpec = ...` at top level and has no exports.
  const factory = new Function('require', `${src}\nreturn LedgerSpec;`);
  return factory(localRequire);
}

const LedgerSpec = loadGenerated();

const RESULT_NAMES = ['Ok', 'InvalidAccount', 'SameAccount', 'InvalidAmount', 'InsufficientFunds'];

function toInt(x) {
  if (!Number.isSafeInteger(x)) throw new TypeError(`expected a safe integer, got ${x}`);
  return new BigNumber(x);
}

function fromInt(b) {
  const n = b.toNumber();
  if (!Number.isSafeInteger(n)) throw new RangeError(`value out of safe range: ${b.toString()}`);
  return n;
}

function fromResult(r) {
  for (const name of RESULT_NAMES) if (r[`is_${name}`]) return name;
  throw new Error(`unknown Result: ${r}`);
}

function fromKind(k) {
  if (k.is_Deposit) return 'Deposit';
  if (k.is_Withdraw) return 'Withdraw';
  if (k.is_Transfer) return 'Transfer';
  throw new Error(`unknown Kind: ${k}`);
}

function fromRecord(r) {
  return {
    seq: fromInt(r.dtor_seqNo),
    kind: fromKind(r.dtor_kind),
    from: fromInt(r.dtor_from),
    to: fromInt(r.dtor_to),
    amount: fromInt(r.dtor_amount),
  };
}

class Ledger {
  constructor(n) {
    this._d = new LedgerSpec.Ledger();
    this._d.__ctor(toInt(n));
  }
  get n() { return fromInt(this._d.n); }
  deposit(id, amount) { return fromResult(this._d.Deposit(toInt(id), toInt(amount))); }
  withdraw(id, amount) { return fromResult(this._d.Withdraw(toInt(id), toInt(amount))); }
  transfer(from, to, amount) { return fromResult(this._d.Transfer(toInt(from), toInt(to), toInt(amount))); }
  findFirstAtOrAfter(s) { return fromInt(this._d.FindFirstAtOrAfter(toInt(s))); }
  balance(id) { return fromInt(this._d.GetBalance(toInt(id))); }
  balances() { return Array.from(this._d.bal, fromInt); }
  history() { return Array.from(this._d.hist, fromRecord); }
}

module.exports = { Ledger, RESULT_NAMES };
