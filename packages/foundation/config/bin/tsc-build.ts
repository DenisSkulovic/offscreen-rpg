// `node node_modules/@offscreen/config/bin/tsc-build.ts [tsc options]`: builds a TypeScript unit so
// that `dist` holds only what the current sources produce (engineering environment invariant).
//
// tsc emits into a staging folder of this build's own (`dist.next-*`), so two builds of one unit (the
// dev watch and a check) never read or delete each other's output. On success the staged files are
// written into `dist` where they changed and outputs the sources no longer produce are removed; the
// `dist` directory itself is never replaced, so `node --watch` on it keeps working. `noEmitOnError`
// makes a failed compile write nothing, and the last good `dist` stays as it was. A build interrupted
// while publishing leaves `dist` partly updated until the next build.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';

const target = 'dist';

const files = (root: string, dir = ''): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(root, path) : [path];
  });

const folders = (root: string, dir = ''): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => [
      ...folders(root, join(dir, entry.name)),
      join(dir, entry.name),
    ]);

function publish(staged: string): void {
  const produced = new Set(files(staged));
  for (const file of produced) {
    const from = join(staged, file);
    const to = join(target, file);
    if (existsSync(to) && readFileSync(to).equals(readFileSync(from))) {
      continue;
    }
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
  // `force`: a concurrent build of this unit may have removed the same file or folder already.
  for (const file of files(target)) {
    if (!produced.has(file)) {
      rmSync(join(target, file), { force: true });
    }
  }
  for (const folder of folders(target)) {
    const path = join(target, folder);
    if (existsSync(path) && readdirSync(path).length === 0) {
      rmSync(path, { recursive: true, force: true });
    }
  }
}

const staged = mkdtempSync('dist.next-');
try {
  const tsc = spawnSync('tsc', [...process.argv.slice(2), '--outDir', staged], {
    stdio: 'inherit',
  });
  if (tsc.error) {
    console.error(`tsc-build: cannot run tsc: ${tsc.error.message}`);
  }
  if (tsc.status === 0) {
    publish(staged);
  } else {
    process.exitCode = tsc.status ?? 1;
  }
} finally {
  rmSync(staged, { recursive: true, force: true });
}
