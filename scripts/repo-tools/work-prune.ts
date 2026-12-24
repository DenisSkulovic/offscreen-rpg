// Deletes archived work items closed two or more days ago, records each in its month's ledger
// and turns links into them into permanent links (work/REQUIREMENTS.md WK-3 to WK-6).
// Run from the repository root of a clean tree; it stages its changes.
//
// Usage: pnpm work:prune [--today <yyyy-mm-dd>]
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import process from 'node:process';
import * as prettier from 'prettier';

const LEAF = /^(\d{4}-\d{2}-\d{2})--[a-z0-9][a-z0-9-]*$/;
const HEADER = '| Item | Closed | Outcome | Locator |';
// Formatting pads the cells, so a header is recognized by its cell texts.
const cells = (line: string): string =>
  line
    .split('|')
    .slice(1, -1)
    .map((c) => c.trim())
    .join('|');
const isHeader = (line: string): boolean => cells(line) === cells(HEADER);
const OUTCOME_LIMIT = 120;

const git = (...a: string[]): string =>
  execFileSync('git', a, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
const tryGit = (...a: string[]): string | undefined => {
  try {
    return git(...a);
  } catch {
    return undefined;
  }
};
const isCalendarDate = (text: string): boolean => {
  const time = Date.parse(`${text}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(text) &&
    !Number.isNaN(time) &&
    new Date(time).toISOString().startsWith(text)
  );
};
const dirs = (path: string): string[] =>
  existsSync(path)
    ? readdirSync(path, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
    : [];

// WK-5: every input is checked before anything is written.
const args = process.argv.slice(2);
const today = args.includes('--today')
  ? (args[args.indexOf('--today') + 1] ?? '')
  : new Date().toLocaleDateString('en-CA');
type Item = Readonly<{ month: string; leaf: string; path: string }>;
const items: Item[] = dirs('work/archive').flatMap((month) =>
  dirs(join('work/archive', month)).flatMap((area) =>
    dirs(join('work/archive', month, area)).map((leaf) => ({
      month,
      leaf,
      path: `work/archive/${month}/${area}/${leaf}`,
    })),
  ),
);
const origin = tryGit('remote', 'get-url', 'origin') ?? '';
const problems = [
  ...(isCalendarDate(today)
    ? []
    : [`--today is not a calendar date: ${today}`]),
  ...(git('status', '--porcelain', '--untracked-files=no') === ''
    ? []
    : ['the tree has uncommitted changes to tracked files']),
  ...(git('status', '--porcelain', '--', 'work/archive') === ''
    ? []
    : ['work/archive has untracked or uncommitted files']),
  ...(origin ? [] : ['the repository has no origin remote']),
  ...items
    .filter(({ month, leaf }) => {
      const date = LEAF.exec(leaf)?.[1];
      return !date || !isCalendarDate(date) || date.slice(0, 7) !== month;
    })
    .map(
      ({ path }) => `not <yyyy-mm-dd>--<slug> under its closing month: ${path}`,
    ),
];
if (problems.length > 0) {
  for (const problem of problems) {
    console.error(problem);
  }
  console.error('work:prune changed nothing.');
  process.exit(1);
}

const head = git('rev-parse', 'HEAD');
const repository = origin
  .replace(/^git@github\.com:/, 'https://github.com/')
  .replace(/\.git$/, '');
const ageInDays = (date: string): number =>
  Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
const due = items.filter(({ leaf }) => ageInDays(leaf.slice(0, 10)) >= 2);

// WK-6: a one-line outcome from the month index, else the record's State line, else its first prose line.
const oneLine = (text: string): string =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/\|/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
const shorten = (text: string): string =>
  text.length <= OUTCOME_LIMIT
    ? text
    : `${text.slice(0, OUTCOME_LIMIT - 1).replace(/\s+\S*$/, '')}…`;
const outcome = ({ month, leaf, path }: Item): string => {
  const index = join('work/archive', month, 'README.md');
  const line = existsSync(index)
    ? readFileSync(index, 'utf8')
        .split('\n')
        .find((l) => l.includes(`/${leaf}/`))
    : undefined;
  if (line?.includes(' — ')) {
    return shorten(oneLine(line.slice(line.indexOf(' — ') + 3)));
  }
  const record = readdirSync(path).find((f) => /^[A-Z][A-Z-]*\.md$/.test(f));
  const lines = record
    ? readFileSync(join(path, record), 'utf8').split('\n')
    : [];
  const state = lines.find((l) => /^\*\*(State|Standing|Status):?\*\*/.test(l));
  const prose = lines.find((l) => /^[A-Za-z]/.test(l));
  return shorten(oneLine(state ?? prose ?? 'Closed')) || 'Closed';
};

// WK-3: one row per item in its closing month's ledger; an existing row is kept.
const rowsByMonth = new Map<string, string[]>();
const written = new Set<string>();
for (const item of due) {
  const file = `work/ledger/${item.month}.md`;
  if (
    existsSync(file) &&
    readFileSync(file, 'utf8').includes(`\`${item.leaf}\``)
  ) {
    continue;
  }
  const row = `| \`${item.leaf}\` | ${item.leaf.slice(0, 10)} | ${outcome(item)} | \`${head}:${item.path}\` |`;
  rowsByMonth.set(file, [...(rowsByMonth.get(file) ?? []), row]);
}
for (const [file, rows] of rowsByMonth) {
  const month = file.slice('work/ledger/'.length, -'.md'.length);
  const lines = existsSync(file)
    ? readFileSync(file, 'utf8').trimEnd().split('\n')
    : [`# Closure ledger | ${month}`];
  let at = lines.findIndex(isHeader);
  if (at === -1) {
    lines.push('', '## Pruned items', '', HEADER, '| --- | --- | --- | --- |');
    at = lines.length - 2;
  }
  let end = at + 2;
  while (lines[end]?.startsWith('|')) {
    end++;
  }
  lines.splice(end, 0, ...rows);
  writeFileSync(file, `${lines.join('\n')}\n`);
  written.add(file);
}

for (const { path } of due) {
  git('rm', '-r', '-q', path);
}

// WK-4: a relative link whose target the deletion removed becomes a permanent link at HEAD.
const removed = (target: string): boolean =>
  target.startsWith('work/archive/') &&
  !existsSync(target) &&
  tryGit('cat-file', '-e', `${head}:${target}`) !== undefined;
const inline =
  /(!?)\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^)\s]+))(\s+"[^"]*")?\s*\)/g;
const definition = /^(\s*\[[^\]]+\]:\s*)(?:<([^>]+)>|(\S+))(.*)$/;
const gitKind = (resolved: string): string =>
  git('cat-file', '-t', `${head}:${resolved}`) === 'tree' ? 'tree' : 'blob';
const permanent = (
  file: string,
  target: string,
  image: boolean,
): string | undefined => {
  if (/^[a-z]+:|^#|^\//i.test(target)) {
    return undefined;
  }
  const [path = '', anchor = ''] = target.split(/(?=#)/);
  let decoded: string;
  try {
    decoded = decodeURI(path);
  } catch {
    return undefined;
  }
  const resolved = posix
    .normalize(posix.join(posix.dirname(file), decoded))
    .replace(/\/$/, '');
  if (!removed(resolved)) {
    return undefined;
  }
  const kind = image ? 'raw' : gitKind(resolved);
  return `${repository}/${kind}/${head}/${resolved}${anchor}`;
};
for (const file of git('ls-files', '*.md')
  .split('\n')
  .filter((f) => f && existsSync(f))) {
  const text = readFileSync(file, 'utf8');
  let fenced = false;
  const rewritten = text
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fenced = !fenced;
      }
      if (fenced) {
        return line;
      }
      const asDefinition = definition.exec(line);
      if (asDefinition) {
        const [, start = '', angled, bare = '', end = ''] = asDefinition;
        const url = permanent(file, angled ?? bare, false);
        return url ? `${start}${url}${end}` : line;
      }
      return line.replace(inline, (link, ...groups: (string | undefined)[]) => {
        const [bang = '', label = '', angled, bare = '', title = ''] = groups;
        const url = permanent(file, angled ?? bare, bang === '!');
        return url ? `${bang}[${label}](${url}${title})` : link;
      });
    })
    .join('\n');
  if (rewritten !== text) {
    writeFileSync(file, rewritten);
    written.add(file);
  }
}
// WK-8: what the prune writes passes the format check.
for (const file of written) {
  const options = (await prettier.resolveConfig(file)) ?? {};
  const text = readFileSync(file, 'utf8');
  writeFileSync(
    file,
    await prettier.format(text, { ...options, filepath: file }),
  );
}
git(
  'add',
  '-A',
  '--',
  'work/ledger',
  ...git('ls-files', '-m', '*.md').split('\n').filter(Boolean),
);
console.log(
  `work:prune deleted ${String(due.length)} archived item(s), kept ${String(items.length - due.length)}.`,
);
