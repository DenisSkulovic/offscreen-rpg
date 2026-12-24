// Checks the open work records (work/REQUIREMENTS.md WK-9 to WK-15) and prints every refusal.
//
// Usage: pnpm check:work [--root <dir>] [--today <yyyy-mm-dd>]
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const args = process.argv.slice(2);
const option = (name: string): string | undefined =>
  args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const root = option('--root') ?? process.cwd();
const today = option('--today') ?? new Date().toISOString().slice(0, 10);

const ITEM_STATES = [
  'Proposed',
  'Ready',
  'Selected',
  'In progress',
  'In verification',
  'Done',
  'Cancelled',
  'Superseded',
];
const PROPOSAL_STATES = [
  'Exploring',
  'Baselined',
  'Done',
  'Cancelled',
  'Superseded',
];
const TERMINAL = ['Done', 'Cancelled', 'Superseded'];
const RECORDS: Readonly<Record<string, readonly string[]>> = {
  'INITIATIVE.md': ITEM_STATES,
  'PROPOSAL.md': PROPOSAL_STATES,
  'EPIC.md': ITEM_STATES,
  'ISSUE.md': ITEM_STATES,
};
const SUPPORT = ['reviews', 'prototypes', 'evidence'];
const ISSUE_HEADINGS = [
  'Outcome',
  'Requirements',
  'Scope',
  'Specification impact',
  'Plan',
  'Verification plan',
  'Footprint',
  'Progress',
];
const STATUS_MAX_DAYS = 30;

const problems: string[] = [];
const refuse = (id: string, message: string): void => {
  problems.push(`${id} ${message}`);
};
const subfolders = (path: string): string[] =>
  readdirSync(path, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
const git = (...a: string[]): string | undefined => {
  try {
    return execFileSync('git', ['-C', root, ...a], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
};

const open = join(root, 'work/open');
type Item = Readonly<{
  /** Its folder, from the root. */
  rel: string;
  parent: Item | undefined;
  record: string;
  text: string;
  /** Undefined when the record states none that its kind may have. */
  state: string | undefined;
}>;
const items: Item[] = [];
const recordProblem = (rel: string, found: readonly string[]): void => {
  const detail =
    found.length === 0
      ? 'no record'
      : `${String(found.length)} records (${found.join(', ')})`;
  refuse(
    'WK-9',
    `${rel} holds ${detail}; it needs exactly one of ${Object.keys(RECORDS).join(', ')}`,
  );
};
const readItem = (
  rel: string,
  parent: Item | undefined,
  record: string,
): Item => {
  const text = readFileSync(join(root, rel, record), 'utf8');
  const states = RECORDS[record] ?? [];
  const value = /^\*\*State:\*\*(.*)$/m.exec(text)?.[1]?.trim();
  const state = states.find((each) => each === value);
  if (state === undefined) {
    refuse(
      'WK-10',
      `${rel}/${record} first State line is ${value === undefined ? 'missing' : `"${value}"`}; it must be exactly one of: ${states.join(', ')}`,
    );
  }
  const item = { rel, parent, record, text, state };
  items.push(item);
  return item;
};
const walk = (rel: string, parent: Item | undefined): void => {
  const dir = join(root, rel);
  const found = Object.keys(RECORDS).filter((r) => existsSync(join(dir, r)));
  const [record, ...more] = found;
  let item = parent;
  if (record === undefined || more.length > 0) {
    recordProblem(rel, found);
  } else {
    item = readItem(rel, parent, record);
  }
  for (const name of subfolders(dir)) {
    if (!SUPPORT.includes(name)) {
      walk(`${rel}/${name}`, item);
    }
  }
};
const topLevel = existsSync(open) ? subfolders(open) : [];
for (const name of topLevel) {
  walk(`work/open/${name}`, undefined);
}

for (const item of items) {
  if (!item.state) {
    continue;
  }
  if (TERMINAL.includes(item.state)) {
    if (item.parent === undefined) {
      refuse('WK-11', `${item.rel} is ${item.state}; archive it`);
    } else if (item.parent.state && TERMINAL.includes(item.parent.state)) {
      refuse(
        'WK-11',
        `${item.rel} is ${item.state} inside ${item.parent.rel}, which is ${item.parent.state}; archive the parent`,
      );
    }
  }
  if (item.record !== 'ISSUE.md') {
    continue;
  }
  if (!['Proposed', 'Ready', 'Selected', ...TERMINAL].includes(item.state)) {
    const missing = ISSUE_HEADINGS.filter(
      (h) => !new RegExp(`^## ${h}\\s*$`, 'm').test(item.text),
    );
    if (missing.length > 0) {
      refuse(
        'WK-13',
        `${item.rel}/ISSUE.md is ${item.state} but lacks the headings: ${missing.join(', ')}`,
      );
    }
  }
  const branch = /^\*\*Branch:\*\*\s*`([^`]+)`/m.exec(item.text)?.[1];
  if (branch && !TERMINAL.includes(item.state)) {
    const ref = (name: string) =>
      git('rev-parse', '--verify', '--quiet', `${name}^{commit}`);
    const main = ref('origin/main') ?? ref('main');
    const tip = ref(branch) ?? ref(`origin/${branch}`);
    if (
      main &&
      tip &&
      tip !== main &&
      git('merge-base', '--is-ancestor', tip, main) !== undefined
    ) {
      refuse(
        'WK-14',
        `${item.rel}/ISSUE.md is ${item.state} but its branch ${branch} is merged into main; close it`,
      );
    }
  }
}

// WK-12: the Open table of the work README.
const readme = existsSync(join(root, 'work/README.md'))
  ? readFileSync(join(root, 'work/README.md'), 'utf8')
  : '';
const section =
  /^## Open\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(readme)?.[1] ?? '';
const rows = [
  ...section.matchAll(/^\|[^\n]*?\]\(open\/([^/)]+)\/([^)#]+)\)/gm),
].map(([, folder = '', file = '']) => ({ folder, file }));
for (const name of topLevel) {
  const count = rows.filter(({ folder }) => folder === name).length;
  if (count !== 1) {
    refuse(
      'WK-12',
      `work/README.md Open table has ${String(count)} rows for open/${name}; it needs exactly one`,
    );
  }
}
for (const { folder, file } of rows) {
  if (!existsSync(join(open, folder, file))) {
    refuse(
      'WK-12',
      `work/README.md Open table row links to open/${folder}/${file}, which does not exist`,
    );
  }
}

// WK-15: STATUS.md carries a recent As of date.
const status = existsSync(join(root, 'STATUS.md'))
  ? readFileSync(join(root, 'STATUS.md'), 'utf8')
  : '';
const asOf = /^\*\*As of:\*\*\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(status)?.[1];
const age = asOf
  ? (Date.parse(today) - Date.parse(asOf)) / 86_400_000
  : undefined;
if (age === undefined || age > STATUS_MAX_DAYS) {
  refuse(
    'WK-15',
    asOf
      ? `STATUS.md is as of ${asOf}, more than ${String(STATUS_MAX_DAYS)} days before ${today}; re-read it, correct it and renew the date`
      : 'STATUS.md has no "**As of:** yyyy-mm-dd" line',
  );
}

if (problems.length > 0) {
  console.log(problems.join('\n'));
  console.log(`\ncheck:work: ${String(problems.length)} refusal(s)`);
  process.exit(1);
}
console.log('check:work: ok');
