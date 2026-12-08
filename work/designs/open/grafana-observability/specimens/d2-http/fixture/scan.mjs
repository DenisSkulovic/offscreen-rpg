/* global process, console */
import { readFileSync } from 'node:fs';
const NEEDLES = /SENTINEL[-A-Z0-9a-z]*|203\.0\.113\.77|sentinel-host\.test/g;
for (const v of process.argv.slice(2)) {
  const o = JSON.parse(readFileSync(`out/${v}.json`));
  const hits = {};
  const walk = (x, where) => {
    if (typeof x === 'string')
      for (const m of x.match(NEEDLES) ?? [])
        (hits[where] ??= new Set()).add(m);
    else if (x && typeof x === 'object')
      for (const [k, y] of Object.entries(x))
        walk(y, Array.isArray(x) ? where : `${where}.${k}`);
  };
  for (const c of o.cases)
    for (const part of ['spans', 'metrics', 'logs', 'stdout'])
      walk(c[part], part);
  console.log(`#### ${v}`);
  for (const [k, s] of Object.entries(hits))
    console.log(' ', k, [...s].join(' '));
}
