// Requirement trace check: every requirement statement and every test name each other.
// A script because no maintained tool reads this repository's statement grammar. Run from the
// repository root: node scripts/repo-tools/check-trace.ts [--target <ref>] [root]
// With --target, a finding the target tree does not have blocks too: a candidate never adds a
// violation, while existing ones stay reported until fixed (engineering environment, no hidden debt).
// Link resolution of the sets is owned by `pnpm docs:links` (remark-validate-links), not here.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import process from 'node:process';

import { citationFindings } from './check-trace-citations.ts';
import { folderListFindings } from './check-trace-folders.ts';
import { formatFindings } from './check-trace-format.ts';
import { kindFindings } from './check-trace-kinds.ts';
import { missingSections, type Finding } from './check-trace-sections.ts';
import { serviceListFindings } from './check-trace-services.ts';
import { specFindings } from './check-trace-specs.ts';
import { readStatements } from './check-trace-statements.ts';
import { findingsAt } from './check-trace-target.ts';

const args = process.argv.slice(2);
const targetAt = args.indexOf('--target');
const target = targetAt >= 0 ? args.splice(targetAt, 2)[1] : undefined;
const self = import.meta.filename;
const root = args[0] ?? join(import.meta.dirname, '../..');
const SET_NAME = 'REQUIREMENTS.md';
const SKIP = new Set([
  'node_modules',
  'dist',
  'build',
  '.git',
  '.next',
  '.turbo',
  'archive',
  'coverage',
]);

const walk = (dir: string): string[] =>
  readdirSync(dir)
    .filter((name) => !SKIP.has(name))
    .map((name) => join(dir, name))
    .flatMap((path) => (statSync(path).isDirectory() ? walk(path) : [path]));
const rel = (path: string): string => relative(root, path) || '.';

// Units: every workspace, every infrastructure directory with a README, every directory with a set.
const workspaceGlobs = (): string[] => {
  const text = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8');
  const list =
    /^packages:.*\n((?:\s+-\s+\S.*(?:\n|$))*)/m.exec(text)?.[1] ?? '';
  return [...list.matchAll(/^\s+-\s+(\S+)/gm)].map(([, glob = '']) => glob);
};
const workspaceDirs = workspaceGlobs().flatMap((glob) => {
  if (!glob.endsWith('/*')) {
    return [glob];
  }
  const parent = glob.slice(0, -2);
  return existsSync(join(root, parent))
    ? readdirSync(join(root, parent))
        .map((name) => `${parent}/${name}`)
        .filter((dir) => existsSync(join(root, dir, 'package.json')))
    : [];
});

const files = walk(root);
const setFiles = files.filter(
  (file) => !file.includes('/assets/') && file.split('/').at(-1) === SET_NAME,
);
const infrastructureDirs = existsSync(join(root, 'infra'))
  ? readdirSync(join(root, 'infra'))
      .map((name) => `infra/${name}`)
      .filter((dir) => existsSync(join(root, dir, 'README.md')))
  : [];
const units = [
  ...new Set([
    ...workspaceDirs,
    ...setFiles.map((file) => rel(dirname(file))),
    ...infrastructureDirs,
  ]),
]
  .filter((dir) => existsSync(join(root, dir)))
  .sort((a, b) => b.length - a.length); // deepest first, for nearest-unit lookup

/** Rule 4: every unit has a set, and its README links the set in the first lines. */
function unitFindings(): Finding[] {
  const withSet = new Set(setFiles.map((file) => rel(dirname(file))));
  return units.flatMap((unit) => {
    const readme = join(root, unit, 'README.md');
    if (unit === '.' || !(workspaceDirs.includes(unit) || existsSync(readme))) {
      return [];
    }
    if (!withSet.has(unit)) {
      return [{ unit, text: 'has no requirement set' }];
    }
    if (!existsSync(readme)) {
      return [];
    }
    const head = readFileSync(readme, 'utf8').split('\n').slice(0, 8);
    return head.join('\n').includes(`](${SET_NAME}`)
      ? []
      : [{ unit, text: `README does not link ${SET_NAME} in its first lines` }];
  });
}

const { statements, twice } = readStatements({ root, setFiles });
const cited = citationFindings({ root, files, units, statements });
const specs = specFindings({ root, files, units });
const ofRule = (rule: number, found: readonly Finding[]) =>
  found.map((finding) => ({ rule, ...finding }));
const findings = [
  ...ofRule(1, cited.untested),
  ...ofRule(2, [...twice, ...cited.unknown]),
  ...ofRule(3, cited.disagreeing),
  ...ofRule(4, unitFindings()),
  ...ofRule(5, serviceListFindings({ root, files, setFiles, statements })),
  ...ofRule(6, folderListFindings({ root, setFiles })),
  ...ofRule(7, missingSections({ root, files, setFiles })),
  ...ofRule(8, specs.findings),
  ...ofRule(9, kindFindings({ root, files, units })),
  ...ofRule(10, formatFindings({ root, files, setFiles })),
];

const key = (f: (typeof findings)[number]): string =>
  `${String(f.rule)}|${f.text}`;
if (process.env.TRACE_JSON) {
  console.log(JSON.stringify(findings.map(key)));
  process.exit(0);
}

const targetFindings = target ? findingsAt(target, { root, self }) : undefined;
const added = targetFindings
  ? findings.filter((f) => !targetFindings.has(key(f)))
  : [];
if (target) {
  console.log(`new against ${target}: ${String(added.length)}`);
  for (const f of added) {
    console.log(`  rule ${String(f.rule)} ${f.unit}: ${f.text}`);
  }
}

const BLOCKING = new Set(
  (process.env.TRACE_BLOCKING ?? '2,5,6,8,9').split(',').map(Number),
);
const TITLES = [
  'statement without test or method',
  'test cites a missing ID, or an ID is declared twice',
  '(not built) and expected-failure test disagree',
  'unit without a set, or README without the set link',
  'service list and service files disagree',
  'folder list and code disagree',
  'set without the `## Folders` or `## Services` section',
  'file with logic without its spec beside it, or a unit test elsewhere',
  'server-side file without a kind, or that breaks its kind',
  'requirement set that departs from the one format',
];
const byName = <T>([a]: [string, T], [b]: [string, T]): number =>
  a < b ? -1 : 1;

/** Prints what a rule found, by unit, and returns how many of them block. */
function printRule(rule: number, title: string): number {
  const list = findings.filter((f) => f.rule === rule);
  const blocks = BLOCKING.has(rule);
  console.log(
    `rule ${String(rule)} ${blocks ? 'FAIL' : 'REPORT'}: ${title}: ${String(list.length)}`,
  );
  const perUnit = new Map<string, Finding[]>();
  for (const finding of list) {
    const found = perUnit.get(finding.unit) ?? [];
    perUnit.set(finding.unit, [...found, finding]);
  }
  for (const [unit, found] of [...perUnit].sort(byName)) {
    console.log(`  ${unit}: ${String(found.length)}`);
    if (blocks || process.env.TRACE_VERBOSE) {
      for (const { text } of found) {
        console.log(`    ${text}`);
      }
    }
  }
  return blocks ? list.length : 0;
}
const blocked =
  TITLES.reduce((sum, title, index) => sum + printRule(index + 1, title), 0) +
  added.filter((f) => !BLOCKING.has(f.rule)).length;
const lead = [...cited.untraced].sort(byName);
console.log(
  `untraced tests (leads, not errors): ${String(lead.reduce((n, [, c]) => n + c, 0))} in ${String(lead.length)} units`,
);
if (process.env.TRACE_VERBOSE) {
  for (const [unit, count] of lead) {
    console.log(`  ${unit}: ${String(count)}`);
  }
}
console.log(
  `unit tests not beside their files yet (leads, not errors): ${String(specs.pending.length)} units: ${specs.pending.join(', ')}`,
);
console.log(
  blocked === 0 ? 'PASS' : `FAIL: ${String(blocked)} blocking finding(s)`,
);
process.exit(blocked === 0 ? 0 : 1);
