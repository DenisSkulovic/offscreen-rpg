// STOR-INV-1 trace generator. Deterministic (seeded). Writes each history as revision files
// plus manifest.json [{rev, parent}] so every strategy reads identical inputs.
// Usage: node gen.mjs <corpusDir> <repoDocsDir> <outDir>
import {
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';

const [corpusDir, repoDocsDir, outDir] = process.argv.slice(2);

let seed = 20261206;
const rnd = () => {
  // mulberry32
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// --- pools -------------------------------------------------------------------------------
function proseParagraphs() {
  const out = [];
  for (const f of readdirSync(corpusDir).sort()) {
    let t = readFileSync(join(corpusDir, f), 'utf8').replace(/\r\n/g, '\n');
    const s = t.indexOf('*** START');
    const e = t.indexOf('*** END');
    if (s >= 0 && e > s) t = t.slice(t.indexOf('\n', s) + 1, e);
    for (const p of t.split(/\n{2,}/)) {
      const q = p.trim();
      if (q.length >= 40) out.push(q);
    }
  }
  return out;
}
function walk(dir, acc = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (n.endsWith('.md')) acc.push(p);
  }
  return acc;
}
function notesParagraphs() {
  const out = [];
  for (const f of walk(repoDocsDir).sort()) {
    for (const p of readFileSync(f, 'utf8').split(/\n{2,}/)) {
      const q = p.trim();
      if (q.length >= 30) out.push(q);
    }
  }
  return out;
}

// Pools are deduplicated and reset per history; a history never reuses a paragraph (fails instead).
const prose = shuffle([...new Set(proseParagraphs())]);
const notes = shuffle([...new Set(notesParagraphs())]);
let proseAt = 0,
  notesAt = 0;
const resetPools = () => {
  proseAt = 0;
  notesAt = 0;
};
const fresh = (kind) => {
  if (kind === 'notes') {
    if (notesAt >= notes.length)
      throw new Error(`notes pool exhausted (${notes.length})`);
    return notes[notesAt++];
  }
  if (proseAt >= prose.length)
    throw new Error(`prose pool exhausted (${prose.length})`);
  return prose[proseAt++];
};
const freshSpan = (kind, len) => {
  let s = '';
  while (s.length < len) s += (s ? ' ' : '') + fresh(kind);
  const from = ri(0, Math.max(0, s.length - len));
  return s.slice(from, from + len);
};

// --- edit operations over a paragraph array ---------------------------------------------
function initial(kind, bytes) {
  const ps = [];
  let n = 0;
  while (n < bytes) {
    const p = fresh(kind);
    ps.push(p);
    n += Buffer.byteLength(p) + 2;
  }
  return ps;
}
const ops = {
  small(ps, kind) {
    // replace 20–200 chars inside one paragraph
    const i = ri(0, ps.length - 1);
    const p = ps[i];
    const len = ri(20, Math.min(200, Math.max(20, p.length)));
    const at = ri(0, Math.max(0, p.length - len));
    ps[i] = p.slice(0, at) + freshSpan(kind, ri(10, 220)) + p.slice(at + len);
  },
  append(ps, kind) {
    for (let k = ri(1, 3); k > 0; k--) ps.push(fresh(kind));
  },
  insertNearStart(ps, kind) {
    ps.splice(ri(0, Math.min(3, ps.length)), 0, fresh(kind));
  },
  scattered(ps, kind) {
    for (let k = ri(3, 10); k > 0; k--) ops.small(ps, kind);
  },
  rewrite(ps, kind) {
    // small docs: replace 30–60% of paragraphs; large docs: rewrite one chapter-sized region
    if (ps.length > 400) {
      const len = ri(20, 120);
      const from = ri(0, ps.length - len);
      for (let i = from; i < from + len; i++) ps[i] = fresh(kind);
      return;
    }
    const frac = 0.3 + rnd() * 0.3;
    for (let i = 0; i < ps.length; i++) if (rnd() < frac) ps[i] = fresh(kind);
  },
  move(ps) {
    // move a contiguous section elsewhere
    if (ps.length < 6) return;
    const len = ri(2, Math.max(2, Math.floor(ps.length / 8)));
    const from = ri(0, ps.length - len);
    const sec = ps.splice(from, len);
    ps.splice(ri(0, ps.length), 0, ...sec);
  },
  deleteSection(ps) {
    if (ps.length > 6) ps.splice(ri(0, ps.length - 3), ri(1, 3));
  },
};
// Mix for frequently edited supporting documents (agent working revisions).
const MIX = [
  ['small', 35],
  ['append', 25],
  ['insertNearStart', 10],
  ['scattered', 15],
  ['rewrite', 7],
  ['move', 3],
  ['deleteSection', 5],
];
const chooseOp = (mix) => {
  const total = mix.reduce((a, [, w]) => a + w, 0);
  let r = rnd() * total;
  for (const [name, w] of mix) {
    if ((r -= w) < 0) return name;
  }
  return mix[0][0];
};

// Keep a document near a target size band by biasing deletes when too large.
function step(ps, kind, mix, maxBytes) {
  let name = chooseOp(mix);
  const size = ps.reduce((a, p) => a + p.length + 2, 0);
  if (
    maxBytes &&
    size > maxBytes &&
    (name === 'append' || name === 'insertNearStart')
  )
    name = 'deleteSection';
  ops[name](ps, kind);
  return name;
}

function writeHistory(name, revs) {
  console.log(
    `${name}: drew prose ${proseAt}/${prose.length}, notes ${notesAt}/${notes.length}`,
  );
  resetPools();
  const dir = join(outDir, name);
  mkdirSync(dir, { recursive: true });
  const manifest = [];
  revs.forEach((r, i) => {
    writeFileSync(join(dir, `${String(i).padStart(6, '0')}.txt`), r.text);
    manifest.push({ rev: i, parent: r.parent, op: r.op });
  });
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
  const bytes = revs.reduce((a, r) => a + Buffer.byteLength(r.text), 0);
  console.log(
    `${name}: ${revs.length} revisions, ${(bytes / 1048576).toFixed(1)} MiB logical, final ${(Buffer.byteLength(revs.at(-1).text) / 1024).toFixed(0)} KiB`,
  );
}

function linear(
  kind,
  startBytes,
  count,
  mix,
  maxBytes,
  firstParent = null,
  startPs = null,
) {
  const ps = startPs ? [...startPs] : initial(kind, startBytes);
  const revs = [{ text: ps.join('\n\n'), parent: firstParent, op: 'initial' }];
  for (let i = 1; i < count; i++) {
    const op = step(ps, kind, mix, maxBytes);
    revs.push({
      text: ps.join('\n\n'),
      parent: revs.length - 1 + (firstParent === null ? 0 : 0),
      op,
    });
  }
  return { revs, ps };
}

mkdirSync(outDir, { recursive: true });

// H1 frequently edited supporting notes document: 20 KiB start, 1,000 revisions, band 160 KiB.
writeHistory('h1-notes-1000', linear('notes', 20_000, 1000, MIX, 160_000).revs);

// H2 passages: 200 passages, each 3–8 KiB, 1 initial + 2–6 working revisions (mostly small/scattered).
{
  const PASSAGE_MIX = [
    ['small', 50],
    ['scattered', 30],
    ['append', 10],
    ['rewrite', 10],
  ];
  const revs = [];
  for (let p = 0; p < 200; p++) {
    const { revs: r } = linear(
      'prose',
      ri(3000, 8000),
      ri(3, 7),
      PASSAGE_MIX,
      10_000,
    );
    const base = revs.length;
    r.forEach((x, i) =>
      revs.push({
        text: x.text,
        parent: i === 0 ? null : base + i - 1,
        op: x.op,
      }),
    );
  }
  writeHistory('h2-passages-200', revs);
}

// H3 large manuscript-like document: 2.6 MB, 300 revisions of ordinary mixed edits.
writeHistory(
  'h3-large-2600k-300',
  linear('prose', 2_600_000, 300, MIX, 2_900_000).revs,
);

// H4 8 MiB boundary document: 50 revisions, small and scattered edits only (stays under cap).
writeHistory(
  'h4-8mib-50',
  linear(
    'prose',
    8_000_000,
    50,
    [
      ['small', 60],
      ['scattered', 40],
    ],
    8_300_000,
  ).revs,
);

// H5 rewrite-heavy 40 KiB document: 200 revisions, half extensive rewrites.
writeHistory(
  'h5-rewrite-200',
  linear(
    'prose',
    40_000,
    200,
    [
      ['rewrite', 50],
      ['small', 25],
      ['append', 25],
    ],
    60_000,
  ).revs,
);

// H6 append-mostly timeline: 1 KiB to ~400 KiB over 1,000 revisions.
writeHistory(
  'h6-append-1000',
  linear(
    'notes',
    1_000,
    1000,
    [
      ['append', 85],
      ['small', 15],
    ],
    0,
  ).revs,
);

// H7 fork: 600-revision trunk of a 40 KiB notes doc; at revision 300 a fork continues 300 revisions.
{
  const trunk = linear('notes', 40_000, 600, MIX, 160_000);
  // rebuild fork start state from revision 300 text
  const forkStart = trunk.revs[300].text.split('\n\n');
  const fork = linear('notes', 0, 301, MIX, 160_000, 300, forkStart);
  const revs = [...trunk.revs];
  fork.revs.slice(1).forEach((x, i) =>
    revs.push({
      text: x.text,
      parent: i === 0 ? 300 : revs.length - 1,
      op: x.op,
    }),
  );
  writeHistory('h7-fork-600+300', revs);
}
