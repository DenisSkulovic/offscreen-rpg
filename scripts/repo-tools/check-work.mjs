// Checks the open work records (work/REQUIREMENTS.md WK-9 to WK-15) and prints every refusal.
//
// Usage: pnpm check:work [--root <dir>] [--today <yyyy-mm-dd>]
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const args = process.argv.slice(2);
const option = (name) =>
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
const RECORDS = {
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

const problems = [];
const refuse = (id, message) => problems.push(`${id} ${message}`);
const subfolders = (path) =>
  readdirSync(path, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
const git = (...a) => {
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
const items = []; // { rel, dir, record, state, parent }
const recordProblem = (rel, found) => {
  const detail =
    found.length === 0
      ? 'no record'
      : `${found.length} records (${found.join(', ')})`;
  refuse(
    'WK-9',
    `${rel} holds ${detail}; it needs exactly one of ${Object.keys(RECORDS).join(', ')}`,
  );
};
const readItem = (rel, dir, parent, record) => {
  const item = { rel, dir, parent, record, state: undefined };
  const text = readFileSync(join(dir, record), 'utf8');
  item.text = text;
  const line = /^\*\*State:\*\*(.*)$/m.exec(text);
  const value = line?.[1].trim();
  if (value !== undefined && RECORDS[record].includes(value)) {
    item.state = value;
  } else {
    refuse(
      'WK-10',
      `${rel}/${record} first State line is ${line ? `"${value}"` : 'missing'}; it must be exactly one of: ${RECORDS[record].join(', ')}`,
    );
  }
  items.push(item);
  return item;
};
const walk = (dir, rel, parent) => {
  const found = Object.keys(RECORDS).filter((r) => existsSync(join(dir, r)));
  if (found.length !== 1) recordProblem(rel, found);
  const item = found.length === 1 ? readItem(rel, dir, parent, found[0]) : null;
  for (const name of subfolders(dir)) {
    if (!SUPPORT.includes(name)) {
      walk(join(dir, name), `${rel}/${name}`, item ?? parent);
    }
  }
};
const topLevel = existsSync(open) ? subfolders(open) : [];
for (const name of topLevel)
  walk(join(open, name), `work/open/${name}`, undefined);

for (const item of items) {
  if (!item.state) continue;
  if (TERMINAL.includes(item.state)) {
    if (item.parent === undefined) {
      refuse('WK-11', `${item.rel} is ${item.state}; archive it`);
    } else if (TERMINAL.includes(item.parent.state)) {
      refuse(
        'WK-11',
        `${item.rel} is ${item.state} inside ${item.parent.rel}, which is ${item.parent.state}; archive the parent`,
      );
    }
  }
  if (item.record !== 'ISSUE.md') continue;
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
    const ref = (name) =>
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
];
const listed = rows.map((m) => m[1]);
for (const name of topLevel) {
  const count = listed.filter((l) => l === name).length;
  if (count !== 1) {
    refuse(
      'WK-12',
      `work/README.md Open table has ${count} rows for open/${name}; it needs exactly one`,
    );
  }
}
for (const m of rows) {
  if (!existsSync(join(open, m[1], m[2]))) {
    refuse(
      'WK-12',
      `work/README.md Open table row links to open/${m[1]}/${m[2]}, which does not exist`,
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
      ? `STATUS.md is as of ${asOf}, more than ${STATUS_MAX_DAYS} days before ${today}; re-read it, correct it and renew the date`
      : 'STATUS.md has no "**As of:** yyyy-mm-dd" line',
  );
}

if (problems.length > 0) {
  console.log(problems.join('\n'));
  console.log(`\ncheck:work: ${problems.length} refusal(s)`);
  process.exit(1);
}
console.log('check:work: ok');
