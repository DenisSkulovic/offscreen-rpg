// STOR-INV-1 codec probe (§5.4). For one history it encodes revision 1 against revision 0 with the
// proposed delta parameters (level 9, window sized to base + target) and with zstd defaults (level 3),
// reports size and time, and writes base/target/delta files to <outDir> so the reference zstd CLI
// can decode them: zstd -d --patch-from=base.txt delta.zst -o out.txt && cmp out.txt target.txt
// Usage: node codec-probe.mjs <historyDir> <outDir>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';

const [dir, out] = process.argv.slice(2);
const base = readFileSync(join(dir, '000000.txt'));
const target = readFileSync(join(dir, '000001.txt'));
const C = zlib.constants;
const time = (fn) => {
  const a = performance.now();
  const r = fn();
  return [r, +(performance.now() - a).toFixed(1)];
};
const wl = Math.max(17, Math.ceil(Math.log2(base.length + target.length + 1)));
const [proposed, msProposed] = time(() =>
  zlib.zstdCompressSync(target, {
    dictionary: base,
    params: { [C.ZSTD_c_compressionLevel]: 9, [C.ZSTD_c_windowLog]: wl },
  }),
);
const [defaults, msDefaults] = time(() =>
  zlib.zstdCompressSync(target, {
    dictionary: base,
    params: { [C.ZSTD_c_compressionLevel]: 3 },
  }),
);
const back = zlib.zstdDecompressSync(proposed, {
  dictionary: base,
  params: { [C.ZSTD_d_windowLogMax]: 27 },
});
if (Buffer.compare(back, target)) throw new Error('round trip mismatch');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'base.txt'), base);
writeFileSync(join(out, 'target.txt'), target);
writeFileSync(join(out, 'delta.zst'), proposed);
console.log(
  JSON.stringify({
    history: dir.split('/').pop(),
    baseBytes: base.length,
    targetBytes: target.length,
    windowLog: wl,
    proposed: { bytes: proposed.length, ms: msProposed },
    level3Defaults: { bytes: defaults.length, ms: msDefaults },
    node: process.version,
  }),
);
