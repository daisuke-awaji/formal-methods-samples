'use strict';

// Converts implementation traces (JSON Lines entries) into a TLA+ module that
// replays them under TLC and checks every step against Inventory!Next.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const FORMAL = path.join(__dirname, '..', 'formal');

function tlaValue(v) {
  if (Array.isArray(v)) return `<<${v.map(tlaValue).join(', ')}>>`;
  if (typeof v === 'string') return JSON.stringify(v);
  if (Number.isInteger(v)) return String(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  throw new TypeError(`cannot convert ${JSON.stringify(v)} to TLA+`);
}

const VARS = ['remaining', 'version', 'status', 'pc', 'readRem', 'readVer'];

function tlaState(s) {
  for (const v of VARS) if (!(v in s)) throw new Error(`trace state lacks ${v}`);
  return `<<${VARS.map((v) => tlaValue(s[v])).join(', ')}>>`;
}

function tlaTrace(trace) {
  return `<<${trace.map((e) => tlaState(e.state)).join(',\n    ')}>>`;
}

// One module checks many traces: the initial state picks a trace index tr;
// each step moves to the next element of that trace and records whether the
// step satisfies Next (and whether the first element satisfies Init).
function traceModule(name, stock, qty, traces) {
  return String.raw`---- MODULE ${name} ----
EXTENDS Inventory, Sequences, TLC
TStock == ${stock}
TQty   == ${tlaValue(qty)}
T == <<
  ${traces.map(tlaTrace).join(',\n  ')}
  >>
VARIABLES tr, k, ok, bad
tvars == <<vars, tr, k, ok, bad>>

\* Each trace element is <<remaining, version, status, pc, readRem, readVer>>.
AtElem(s) == /\ remaining = s[1] /\ version = s[2] /\ status = s[3]
             /\ pc = s[4] /\ readRem = s[5] /\ readVer = s[6]
ToElem(s) == /\ remaining' = s[1] /\ version' = s[2] /\ status' = s[3]
             /\ pc' = s[4] /\ readRem' = s[5] /\ readVer' = s[6]

TInit == /\ tr \in 1..Len(T)
         /\ k = 1
         /\ AtElem(T[tr][1])
         /\ ok = Init
         /\ bad = IF Init THEN 0 ELSE -1

TNext == /\ k < Len(T[tr])
         /\ tr' = tr
         /\ k' = k + 1
         /\ ToElem(T[tr][k + 1])
         /\ LET good == Next IN
              /\ ok' = (ok /\ good)
              /\ bad' = IF ~good /\ bad = 0 THEN k ELSE bad

TSpec == TInit /\ [][TNext]_tvars

Finished == \A o \in Orders : status[o] \in Terminal
Report == k = Len(T[tr]) => PrintT(<<"VERDICT", tr, ok, bad, Finished>>)
====
`;
}

function traceCfg() {
  return `CONSTANTS
  Stock <- TStock
  Qty <- TQty
SPECIFICATION TSpec
INVARIANT Report
`;
}

// Runs TLC on a batch of traces sharing the same constants. Returns per-trace
// verdicts: { ok, badStep, finished } where badStep is the 1-based index of the
// first step (k -> k+1) that violates Next, -1 if the first state is not Init.
function checkTraces({ name, stock, qty, traces, keepDir }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tla-trace-'));
  fs.copyFileSync(path.join(FORMAL, 'Inventory.tla'), path.join(dir, 'Inventory.tla'));
  fs.writeFileSync(path.join(dir, `${name}.tla`), traceModule(name, stock, qty, traces));
  fs.writeFileSync(path.join(dir, `${name}.cfg`), traceCfg());
  const r = spawnSync('java', ['-XX:+UseParallelGC', '-cp', process.env.TLA2TOOLS, 'tlc2.TLC',
    '-workers', '1', '-deadlock', '-noGenerateSpecTE', '-metadir', path.join(dir, 'meta'),
    '-config', `${name}.cfg`, `${name}.tla`], { cwd: dir, encoding: 'utf8', maxBuffer: 64 << 20 });
  const output = `${r.stdout || ''}${r.stderr || ''}`;
  if (keepDir) {
    fs.mkdirSync(keepDir, { recursive: true });
    fs.copyFileSync(path.join(dir, `${name}.tla`), path.join(keepDir, `${name}.tla`));
    fs.writeFileSync(path.join(keepDir, `${name}.log`), output);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  const verdicts = new Map();
  for (const m of output.matchAll(/<<"VERDICT", (\d+), (TRUE|FALSE), (-?\d+), (TRUE|FALSE)>>/g)) {
    verdicts.set(Number(m[1]), { ok: m[2] === 'TRUE', badStep: Number(m[3]), finished: m[4] === 'TRUE' });
  }
  const noError = output.includes('No error has been found') && !output.includes('Error:');
  return { verdicts, noError, output };
}

module.exports = { tlaValue, tlaState, traceModule, checkTraces };
