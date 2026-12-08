'use strict';
// formal/enum.als を `exec -r 0 -t text` で全件出したディレクトリを読み、
// 1 行 1 インスタンスの JSON Lines（world と Alloy が許可とした組の集合）に変換する。
// 使い方: node build-oracle.js <alloy 出力ディレクトリ> <command 名> <出力 .jsonl>
const fs = require('node:fs');
const path = require('node:path');
const { parseStates, toWorld, oracle } = require('./alloy-text');

function main() {
  const [dir, cmd, out] = process.argv.slice(2);
  if (!dir || !cmd || !out) {
    console.error('usage: build-oracle.js <dir> <command> <out.jsonl>');
    process.exit(2);
  }
  const re = new RegExp(`^${cmd}-solution-(\\d+)\\.txt$`);
  const files = fs.readdirSync(dir)
    .map((f) => [f, f.match(re)])
    .filter(([, m]) => m)
    .sort((a, b) => Number(a[1][1]) - Number(b[1][1]))
    .map(([f]) => f);
  if (files.length === 0) {
    console.error(`no solutions for ${cmd} in ${dir}`);
    process.exit(1);
  }
  const fd = fs.openSync(out, 'w');
  const byTickets = {};
  for (const f of files) {
    const states = parseStates(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (states.length !== 1) throw new Error(`${f}: expected 1 state, got ${states.length}`);
    const world = toWorld(states[0].rels);
    const { allow, allowAssign } = oracle(states[0].rels);
    const n = Object.keys(world.tickets).length;
    byTickets[n] = (byTickets[n] || 0) + 1;
    fs.writeSync(fd, JSON.stringify({ id: f.replace(/\.txt$/, ''), world, allow, allowAssign }) + '\n');
  }
  fs.closeSync(fd);
  console.log(JSON.stringify({ instances: files.length, byTickets }));
}

main();
