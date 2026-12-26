// Counts files, and lines added and removed, since a base ref, split by kind of file.
// Usage: pnpm repo:footprint --base <ref>   (includes uncommitted edits to tracked and new files)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';

const git = (...args: string[]): string =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

const baseFlag = process.argv.indexOf('--base');
const base = baseFlag === -1 ? undefined : process.argv[baseFlag + 1];
if (!base) {
  process.stderr.write('Usage: pnpm repo:footprint --base <ref>\n');
  process.exit(2);
}
process.chdir(git('rev-parse', '--show-toplevel').trim());

// .gitattributes names the generated files, for GitHub's diff and for this count.
const isGenerated = (path: string): boolean =>
  git('check-attr', 'linguist-generated', '--', path).endsWith(': set\n');

function kindOf(path: string): string {
  if (isGenerated(path)) {
    return 'generated';
  }
  if (path.startsWith('work/')) {
    return 'work records';
  }
  if (path.endsWith('.md')) {
    return 'docs';
  }
  if (
    /\.(test|spec)\.|(^|\/)(test|tests|__tests__|fixtures|e2e)\//.test(path)
  ) {
    return 'tests';
  }
  return 'code and config';
}

// Per package, so growth in one subsystem is visible even when the repository total looks flat.
const packageOf = (path: string): string | undefined =>
  /^(apps\/[^/]+|packages\/[^/]+\/[^/]+|tools\/[^/]+)\//.exec(path)?.[1];

interface Lines {
  files: number;
  added: number;
  removed: number;
}
const totals = new Map<string, Lines>();
const packages = new Map<string, Lines>();
function add(
  map: Map<string, Lines>,
  key: string,
  { files, added, removed }: Lines,
): void {
  const total = map.get(key) ?? { files: 0, added: 0, removed: 0 };
  total.files += files;
  total.added += added;
  total.removed += removed;
  map.set(key, total);
}
function count(path: string, lines: Lines): void {
  const kind = kindOf(path);
  add(totals, kind, lines);
  const pkg = packageOf(path);
  if (pkg) {
    add(packages, `${pkg} (${kind})`, lines);
  }
}

// Compare from where this branch left the base, so other people's commits on the base are not counted.
// With -z a rename is "added, removed, empty" followed by the old and new path.
const fields = git(
  'diff',
  '--numstat',
  '-z',
  '-M',
  git('merge-base', base, 'HEAD').trim(),
).split('\0');
for (let i = 0; i < fields.length - 1; i += 1) {
  const [added, removed, path = ''] = (fields[i] ?? '').split('\t');
  const newPath = path === '' ? fields[(i += 2)] : path;
  if (newPath !== undefined) {
    // '-' marks a binary file, which has no lines
    count(newPath, {
      files: 1,
      added: added === '-' ? 0 : Number(added),
      removed: removed === '-' ? 0 : Number(removed),
    });
  }
}
for (const path of git('ls-files', '--others', '--exclude-standard', '-z')
  .split('\0')
  .filter(Boolean)) {
  const text = readFileSync(path, 'utf8');
  const added = text.includes('\0')
    ? 0
    : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  count(path, { files: 1, added, removed: 0 });
}

const rows = (map: ReadonlyMap<string, Lines>) =>
  [...map].map(([kind, { files, added, removed }]) => ({
    kind,
    files,
    added,
    removed,
    net: added - removed,
  }));
console.table(rows(totals).sort((a, b) => a.kind.localeCompare(b.kind)));
if (packages.size > 0) {
  console.table(rows(packages).sort((a, b) => b.net - a.net));
}
