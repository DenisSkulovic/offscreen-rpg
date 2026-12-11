// STOR-INV-1 native Git replay: one commit per revision (forks as branches), then repack variants.
// Usage: node git.mjs <historyDir> <workDir>
import {
  readFileSync,
  rmSync,
  mkdirSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';

const [dir, work] = process.argv.slice(2);
const name = dir.split('/').pop();
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const N = manifest.length;
const file = (i) => join(dir, `${String(i).padStart(6, '0')}.txt`);
const repo = join(work, `${name}.git`);
rmSync(repo, { recursive: true, force: true });
mkdirSync(repo, { recursive: true });
const git = (...a) =>
  execFileSync('git', ['-C', repo, ...a], { maxBuffer: 1 << 30 }).toString();
git('init', '-q', '--bare');

// Document identity: a new root (parent null) is a new document path; children keep their root's path.
const docOf = new Array(N);
let docs = 0;
manifest.forEach((m, i) => {
  docOf[i] = m.parent === null ? `doc-${docs++}.txt` : docOf[m.parent];
});

// Build fast-import stream: blob marks :b<i>, commit marks :c<i>; each commit's tree = previous tree + change.
const fi = spawn('git', ['-C', repo, 'fast-import', '--quiet', '--depth=50'], {
  stdio: ['pipe', 'inherit', 'inherit'],
});
const w = (s) =>
  new Promise((res) =>
    fi.stdin.write(s) ? res() : fi.stdin.once('drain', res),
  );
const lineOf = new Array(N);
const t0 = performance.now();
for (let i = 0; i < N; i++) {
  const body = readFileSync(file(i));
  await w(`blob\nmark :${2 * i + 1}\ndata ${body.length}\n`);
  await w(body);
  await w('\n');
  const parent = manifest[i].parent;
  lineOf[i] = parent === null || parent !== i - 1 ? `l${i}` : lineOf[i - 1];
  await w(
    `commit refs/heads/${lineOf[i]}\nmark :${2 * i + 2}\ncommitter lab <lab@example.invalid> ${1_700_000_000 + i} +0000\ndata 4\nrev\n`,
  );
  if (parent !== null) await w(`from :${parent * 2 + 2}\n`);
  await w(`M 100644 :${2 * i + 1} ${docOf[i]}\n\n`);
}
fi.stdin.end();
await new Promise((res, rej) =>
  fi.on('close', (c) => (c === 0 ? res() : rej(new Error('fast-import ' + c)))),
);
const importMs = performance.now() - t0;

const size = (p) => {
  let n = 0;
  for (const e of readdirSync(p)) {
    const q = join(p, e);
    const s = statSync(q);
    n += s.isDirectory() ? size(q) : s.size;
  }
  return n;
};
const packBytes = () => size(join(repo, 'objects'));
const logical = manifest.reduce((a, m) => a + statSync(file(m.rev)).size, 0);
const out = {
  history: name,
  revisions: N,
  logicalBytes: logical,
  fastImportBytes: packBytes(),
  fastImportMs: Math.round(importMs),
};

let a = performance.now();
git('repack', '-adq', '-f');
out.repackDefaultMs = Math.round(performance.now() - a);
out.repackDefaultBytes = packBytes();
a = performance.now();
git('repack', '-adq', '-f', '--window=250', '--depth=50');
out.repackAggressiveMs = Math.round(performance.now() - a);
out.repackAggressiveBytes = packBytes();

// Read latency on the aggressive pack: sampled historical blobs through one long-lived cat-file --batch.
const blobs = git('rev-list', '--objects', '--all').trim().split('\n');
const blobIds = [];
for (const line of git(
  'cat-file',
  '--batch-check=%(objectname) %(objecttype)',
  '--batch-all-objects',
)
  .trim()
  .split('\n')) {
  const [id, type] = line.split(' ');
  if (type === 'blob') blobIds.push(id);
}
let s = 7;
const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const sample = Array.from(
  { length: 40 },
  () => blobIds[Math.floor(rnd() * blobIds.length)],
);
const cat = spawn('git', ['-C', repo, 'cat-file', '--batch'], {
  stdio: ['pipe', 'pipe', 'inherit'],
});
let buf = Buffer.alloc(0);
let waiter = null;
cat.stdout.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  waiter?.();
});
const readOne = (id) =>
  new Promise((res) => {
    cat.stdin.write(id + '\n');
    const check = () => {
      const nl = buf.indexOf(10);
      if (nl < 0) return;
      const len = Number(buf.subarray(0, nl).toString().split(' ')[2]);
      if (buf.length < nl + 1 + len + 1) return;
      buf = buf.subarray(nl + 1 + len + 1);
      waiter = null;
      res(len);
    };
    waiter = check;
    check();
  });
const times = [];
for (const id of sample) {
  const b = performance.now();
  await readOne(id);
  times.push(performance.now() - b);
}
cat.stdin.end();
times.sort((x, y) => x - y);
out.readMsP50 = +times[20].toFixed(2);
out.readMsP95 = +times[38].toFixed(2);
out.readMsMax = +times[39].toFixed(2);
out.ratioAggressive = +(logical / out.repackAggressiveBytes).toFixed(1);
out.ratioDefault = +(logical / out.repackDefaultBytes).toFixed(1);
out.objects = blobs.length;
console.log(JSON.stringify(out));
