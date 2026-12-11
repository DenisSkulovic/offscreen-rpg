// STOR-INV-1 in-process strategy replay. Same revision files for every strategy.
// Usage: node strategies.mjs <historyDir> [strategy,...]
// Physical bytes = stored payload bytes (no storage-engine overhead; PostgreSQL and Git measured natively).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';

const [dir, only] = process.argv.slice(2);
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const texts = manifest.map((m) =>
  readFileSync(join(dir, `${String(m.rev).padStart(6, '0')}.txt`)),
);
const N = texts.length;
const logical = texts.reduce((a, b) => a + b.length, 0);
const maxLen = Math.max(...texts.map((t) => t.length));

// deterministic read sample: oldest, newest, and 38 spread revisions
let s = 7;
const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const sample = [
  0,
  N - 1,
  ...Array.from({ length: 38 }, () => Math.floor(rnd() * N)),
];

const C = zlib.constants;
const WL = Math.min(31, Math.max(20, Math.ceil(Math.log2(maxLen * 2 + 1)) + 1));
// Deltas: level 9, window sized to base + target (the --patch-from rule); see the parameter probe.
const zOpts = (level, dict, long = false) => ({
  params: dict
    ? {
        [C.ZSTD_c_compressionLevel]: 9,
        [C.ZSTD_c_windowLog]: Math.max(
          17,
          Math.ceil(Math.log2(dict.length + maxLen + 1)),
        ),
      }
    : {
        [C.ZSTD_c_compressionLevel]: level,
        [C.ZSTD_c_windowLog]: WL,
        ...(long ? { [C.ZSTD_c_enableLongDistanceMatching]: 1 } : {}),
      },
  ...(dict ? { dictionary: dict } : {}),
});
const dOpts = (dict, wl = 27) => ({
  params: { [C.ZSTD_d_windowLogMax]: wl },
  ...(dict ? { dictionary: dict } : {}),
});
const zc = (b, level, dict, long) =>
  zlib.zstdCompressSync(b, zOpts(level, dict, long));
const zd = (b, dict, wl) => zlib.zstdDecompressSync(b, dOpts(dict, wl));

// Proposed STOR-INV-1 chain policy. The same definition is copied into strategies.mjs, pg.mjs and pgread.mjs.
const MAX_DEPTH = 32,
  MAX_RECON = 128 * 1024 * 1024,
  DELTA2TEXT = 2,
  MAX_DEPENDENTS = 16;
function chooseDelta(rec, p, len, encodeDelta) {
  // rec[p]: { depth, chainBytes, dependents, erased }; returns delta payload or null (snapshot)
  if (p === null || p === undefined) return null;
  const b = rec[p];
  if (!b || b.erased || b.dependents >= MAX_DEPENDENTS) return null;
  if (b.depth + 1 > MAX_DEPTH || (b.depth + 2) * len > MAX_RECON) return null;
  const d = encodeDelta();
  if (b.chainBytes + d.length > DELTA2TEXT * len) return null;
  return d;
}

const pct = (arr, p) => {
  const a = [...arr].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(p * a.length))];
};
function report(name, physical, writeMs, readMs, extra = {}) {
  console.log(
    JSON.stringify({
      history: dir.split('/').pop(),
      strategy: name,
      revisions: N,
      logicalBytes: logical,
      physicalBytes: physical,
      ratio: +(logical / physical).toFixed(1),
      bytesPerRevision: Math.round(physical / N),
      writeMsPerRev: +(writeMs / N).toFixed(2),
      readMsP50: +pct(readMs, 0.5).toFixed(2),
      readMsP95: +pct(readMs, 0.95).toFixed(2),
      readMsMax: +Math.max(...readMs).toFixed(2),
      ...extra,
    }),
  );
}
const verify = (i, got) => {
  if (!Buffer.from(got).equals(texts[i])) throw new Error(`mismatch at ${i}`);
};

const strategies = {
  // A-equivalent per-value compression (PostgreSQL TOAST measured natively elsewhere)
  'full-zstd3'() {
    const stored = [];
    let w = 0;
    for (const t of texts) {
      const a = performance.now();
      stored.push(zc(t, 3));
      w += performance.now() - a;
    }
    const r = sample.map((i) => {
      const a = performance.now();
      verify(i, zd(stored[i]));
      return performance.now() - a;
    });
    report(
      'full-zstd3',
      stored.reduce((a, b) => a + b.length, 0),
      w,
      r,
    );
  },
  'full-deflate6'() {
    const stored = [];
    let w = 0;
    for (const t of texts) {
      const a = performance.now();
      stored.push(zlib.deflateSync(t, { level: 6 }));
      w += performance.now() - a;
    }
    const r = sample.map((i) => {
      const a = performance.now();
      verify(i, zlib.inflateSync(stored[i]));
      return performance.now() - a;
    });
    report(
      'full-deflate6',
      stored.reduce((a, b) => a + b.length, 0),
      w,
      r,
    );
  },
  // B: actual Text Versioning package, as built and with size caps lifted
  async 'tv-asis'() {
    await tv('tv-asis');
  },
  async 'tv-lifted'() {
    await tv('tv-lifted');
  },
  // D: maintained codec, anchored single hop (Text Versioning policy, zstd dictionary instead of COPY/ADD)
  'anchor-zstd'() {
    const rec = [];
    let w = 0;
    for (let i = 0; i < N; i++) {
      const a = performance.now();
      const p = manifest[i].parent;
      const full = zc(texts[i], 3);
      let r = {
        kind: 'snap',
        bytes: full,
        gen: p === null ? 1 : rec[p].gen + 1,
      };
      if (p !== null) {
        const anchor = rec[p].kind === 'snap' ? p : rec[p].anchor;
        if (r.gen - rec[anchor].gen <= 31) {
          const d = zc(texts[i], 3, texts[anchor], true);
          if (100 * d.length <= 65 * full.length)
            r = { kind: 'delta', bytes: d, anchor, gen: r.gen };
        }
      }
      rec.push(r);
      w += performance.now() - a;
    }
    const read = (i) =>
      rec[i].kind === 'snap'
        ? zd(rec[i].bytes)
        : zd(rec[i].bytes, zd(rec[rec[i].anchor].bytes));
    const r = sample.map((i) => {
      const a = performance.now();
      verify(i, read(i));
      return performance.now() - a;
    });
    report(
      'anchor-zstd',
      rec.reduce((a, b) => a + b.bytes.length, 0),
      w,
      r,
      { snapshots: rec.filter((x) => x.kind === 'snap').length },
    );
  },
  // D: revlog-style chained deltas against the logical parent, bounded chain length and chain bytes
  'chain-zstd-proposed'() {
    chain();
  },
  // D/E: MediaWiki-style history segments: consecutive revisions of one document compressed together
  'segment-zstd-16m'() {
    segments(16 << 20);
  },
  'segment-zstd-64m'() {
    segments(64 << 20);
  },
};

function chain(maxChain) {
  const rec = [];
  let w = 0;
  for (let i = 0; i < N; i++) {
    const a = performance.now();
    const p = manifest[i].parent;
    const d = chooseDelta(rec, p, texts[i].length, () =>
      zc(texts[i], 9, texts[p]),
    );
    let r;
    if (d) {
      const full = d.length * 4 >= texts[i].length ? zc(texts[i], 3) : null; // delta must beat snapshot
      if (!full || d.length < full.length) {
        r = {
          kind: 'delta',
          bytes: d,
          parent: p,
          depth: rec[p].depth + 1,
          chainBytes: rec[p].chainBytes + d.length,
          dependents: 0,
        };
        rec[p].dependents++;
      } else
        r = {
          kind: 'snap',
          bytes: full,
          depth: 0,
          chainBytes: 0,
          dependents: 0,
        };
    }
    if (!r)
      r = {
        kind: 'snap',
        bytes: zc(texts[i], 3),
        depth: 0,
        chainBytes: 0,
        dependents: 0,
      };
    rec.push(r);
    w += performance.now() - a;
  }
  const read = (i) => {
    const path = [];
    let k = i;
    while (rec[k].kind === 'delta') {
      path.push(k);
      k = rec[k].parent;
    }
    let buf = zd(rec[k].bytes);
    for (let j = path.length - 1; j >= 0; j--)
      buf = zd(rec[path[j]].bytes, buf);
    return buf;
  };
  const r = sample.map((i) => {
    const a = performance.now();
    verify(i, read(i));
    return performance.now() - a;
  });
  report(
    'chain-zstd-proposed',
    rec.reduce((a, b) => a + b.bytes.length, 0),
    w,
    r,
    {
      snapshots: rec.filter((x) => x.kind === 'snap').length,
      maxDepth: Math.max(...rec.map((x) => x.depth)),
    },
  );
}

function segments(limit) {
  // Sealed segments hold whole revisions; the open tail is kept as individual zstd bodies (hot recent history).
  const segs = [];
  const where = new Array(N);
  let cur = [];
  let curBytes = 0;
  let w = 0;
  const seal = () => {
    if (!cur.length) return;
    const a = performance.now();
    const offsets = [];
    let off = 0;
    for (const i of cur) {
      offsets.push([i, off, texts[i].length]);
      off += texts[i].length;
    }
    const blob = zc(Buffer.concat(cur.map((i) => texts[i])), 9, null, true);
    w += performance.now() - a;
    segs.push({ blob, offsets });
    for (const [i, o, l] of offsets) where[i] = { seg: segs.length - 1, o, l };
    cur = [];
    curBytes = 0;
  };
  const HOT = 16; // most recent revisions stay as individual full bodies (hot); older ones compact into segments
  const cold = Math.max(0, N - HOT);
  for (let i = 0; i < cold; i++) {
    if (curBytes + texts[i].length > limit && cur.length) seal();
    cur.push(i);
    curBytes += texts[i].length;
  }
  seal();
  const tail = Array.from({ length: N - cold }, (_, k) => cold + k);
  const tailStored = new Map(tail.map((i) => [i, zc(texts[i], 3)]));
  const read = (i) => {
    if (tailStored.has(i)) return zd(tailStored.get(i));
    const { seg, o, l } = where[i];
    return zd(segs[seg].blob, null, 31).subarray(o, o + l);
  };
  const r = sample.map((i) => {
    const a = performance.now();
    verify(i, read(i));
    return performance.now() - a;
  });
  const coldR = sample
    .filter((i) => !tailStored.has(i))
    .map((i) => {
      const a = performance.now();
      verify(i, read(i));
      return performance.now() - a;
    });
  const physical =
    segs.reduce((a, b) => a + b.blob.length, 0) +
    [...tailStored.values()].reduce((a, b) => a + b.length, 0);
  report(`segment-zstd-${limit >> 20}m`, physical, w, r, {
    segments: segs.length,
    tailRevisions: tail.length,
    coldReadMsP50: coldR.length ? +pct(coldR, 0.5).toFixed(1) : null,
    coldReadMsMax: coldR.length ? +Math.max(...coldR).toFixed(1) : null,
  });
}

async function tv(variant) {
  const { TextVersioning } = await import(`./${variant}/index.js`);
  const store = new Map();
  const objectStore = {
    async putIfAbsent(key, bytes) {
      if (store.has(key)) return 'already-exists';
      store.set(key, Buffer.from(bytes));
      return 'written';
    },
    async get(key) {
      if (!store.has(key)) {
        const { ObjectStorageError } =
          await import('@offscreen/object-storage');
        throw new ObjectStorageError('missing');
      }
      return store.get(key);
    },
  };
  const tvs = new TextVersioning(objectStore);
  const textId = randomUUID();
  const refs = [];
  let w = 0;
  let stoppedAt = null;
  for (let i = 0; i < N; i++) {
    const a = performance.now();
    try {
      const p = manifest[i].parent;
      refs.push(
        p === null && i === 0
          ? await tvs.create(textId, texts[i].toString('utf8'))
          : p === null
            ? await new TextVersioning(objectStore).create(
                randomUUID(),
                texts[i].toString('utf8'),
              )
            : await tvs.revise(refs[p], texts[i].toString('utf8')),
      );
    } catch (e) {
      stoppedAt = {
        revision: i,
        error: e.code ?? e.message,
        bytes: texts[i].length,
      };
      break;
    }
    w += performance.now() - a;
  }
  const done = refs.length;
  const physical = [...store.values()].reduce((a, b) => a + b.length, 0);
  const r = [];
  for (const i of sample.filter((x) => x < done)) {
    const a = performance.now();
    const got = await tvs.read(refs[i]);
    r.push(performance.now() - a);
    if (got.text !== texts[i].toString('utf8')) throw new Error('tv mismatch');
  }
  const doneLogical = texts.slice(0, done).reduce((a, b) => a + b.length, 0);
  console.log(
    JSON.stringify({
      history: dir.split('/').pop(),
      strategy: variant,
      revisions: done,
      of: N,
      logicalBytes: doneLogical,
      physicalBytes: physical,
      ratio: +(doneLogical / physical).toFixed(1),
      bytesPerRevision: Math.round(physical / Math.max(1, done)),
      writeMsPerRev: +(w / Math.max(1, done)).toFixed(2),
      readMsP50: r.length ? +pct(r, 0.5).toFixed(2) : null,
      readMsP95: r.length ? +pct(r, 0.95).toFixed(2) : null,
      objects: store.size,
      stoppedAt,
    }),
  );
}

for (const name of only ? only.split(',') : Object.keys(strategies))
  await strategies[name]();
