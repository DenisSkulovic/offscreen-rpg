// Requirement trace check: every requirement statement and every test name each other.
// A script because no maintained tool reads this repository's statement grammar. Run from the
// repository root: node scripts/repo-tools/check-trace.mjs [--target <ref>] [root]
// With --target, a finding the target tree does not have blocks too: a candidate never adds a
// violation, while existing ones stay reported until fixed (engineering environment, no hidden debt).
// Link resolution of the sets is owned by `pnpm docs:links` (remark-validate-links), not here.
import { execFileSync, execSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileListFindings } from './check-trace-files.mjs';
import { missingSections } from './check-trace-sections.mjs';
import { serviceListFindings } from './check-trace-services.mjs';
import { specFindings } from './check-trace-specs.mjs';

const args = process.argv.slice(2);
const targetAt = args.indexOf('--target');
const target = targetAt >= 0 ? args.splice(targetAt, 2)[1] : undefined;
const self = fileURLToPath(import.meta.url);
const root = args[0] ?? join(dirname(self), '../..');
const SET_NAMES = ['REQUIREMENTS.md', 'CONTRACT.md'];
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
const STATEMENT = /^\s*- \*\*([A-Z]{2,5})-(\d+)\*\*/;
const METHOD = /\((inspection|analysis|demonstration)\)/;
const TEST_FILE =
  /\.(test|spec|integration)\.[cm]?[jt]sx?$|[\\/]tests?[\\/].*\.[cm]?[jt]sx?$/;
const TEST_CALL =
  /\b(it|test|describe)((?:\.\w+)*)\(\s*(['"`])((?:\\.|(?!\3)[^\\])*)\3(\s*,\s*\{[^}]*\btodo\b)?/g;

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
};
const rel = (path) => relative(root, path) || '.';

// Units: every workspace, every infrastructure directory with a README, every directory with a set.
const workspaceGlobs = () => {
  const text = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8');
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith('packages:'));
  const globs = [];
  for (const line of lines.slice(start + 1)) {
    const m = /^\s+-\s+(\S+)/.exec(line);
    if (!m) break;
    globs.push(m[1]);
  }
  return globs;
};
const workspaceDirs = workspaceGlobs().flatMap((glob) => {
  if (!glob.endsWith('/*')) return [glob];
  const parent = join(root, glob.slice(0, -2));
  return existsSync(parent)
    ? readdirSync(parent)
        .map((name) => `${glob.slice(0, -2)}/${name}`)
        .filter((dir) => existsSync(join(root, dir, 'package.json')))
    : [];
});

const files = walk(root);
const setFiles = files.filter(
  (f) => !f.includes('/assets/') && SET_NAMES.includes(f.split('/').at(-1)),
);
const unitDirs = new Set(workspaceDirs);
for (const f of setFiles) unitDirs.add(rel(dirname(f)));
if (existsSync(join(root, 'infra'))) {
  for (const name of readdirSync(join(root, 'infra'))) {
    if (existsSync(join(root, 'infra', name, 'README.md')))
      unitDirs.add(`infra/${name}`);
  }
}
const units = [...unitDirs]
  .filter((dir) => existsSync(join(root, dir)))
  .sort((a, b) => b.length - a.length); // deepest first, for nearest-unit lookup
const unitOf = (path) => units.find((dir) => rel(path).startsWith(`${dir}/`));

// Statements, per set.
const statements = new Map(); // "PFX-n" -> {unit, notBuilt, method}
const findings = [];
const report = (rule, unit, text) => findings.push({ rule, unit, text });
const setOf = new Map();
for (const file of setFiles) {
  const unit = rel(dirname(file));
  setOf.set(unit, rel(file));
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const m = STATEMENT.exec(line);
    if (!m) return;
    let text = line;
    for (
      let j = i + 1;
      j < lines.length && /^\s+\S/.test(lines[j]) && !STATEMENT.test(lines[j]);
      j++
    )
      text += ` ${lines[j]}`;
    const id = `${m[1]}-${m[2]}`;
    if (statements.has(id)) report(2, unit, `${id} is declared twice`);
    statements.set(id, {
      unit,
      notBuilt: /\(not built\b/.test(text),
      method: METHOD.test(text),
    });
  });
}
const prefixes = new Set([...statements.keys()].map((id) => id.split('-')[0]));

// Tests.
const cites = new Map(); // id -> {tests: n, expectedFail: n}
const untraced = new Map();
const tracedTests = [];
function recordCitation(id, file, unit, expectedFail) {
  tracedTests.push({ file: rel(file), id });
  if (!statements.has(id)) {
    report(
      2,
      unit ?? rel(dirname(file)),
      `${rel(file)} cites ${id}, which does not exist`,
    );
    return;
  }
  const c = cites.get(id) ?? { tests: 0, expectedFail: 0 };
  c.tests++;
  if (expectedFail) c.expectedFail++;
  cites.set(id, c);
}

function scanTestFile(file) {
  const unit = unitOf(file);
  const source = readFileSync(file, 'utf8');
  for (const m of source.matchAll(TEST_CALL)) {
    const [, kind, modifiers, , title, todoOption] = m;
    const expectedFail =
      Boolean(todoOption) || /\b(fails|todo)\b/.test(modifiers);
    const ids = [...title.matchAll(/\b([A-Z]{2,5})-(\d+)\b/g)]
      .filter((x) => prefixes.has(x[1]))
      .map((x) => `${x[1]}-${x[2]}`);
    if (kind !== 'describe' && ids.length === 0 && unit) {
      untraced.set(unit, (untraced.get(unit) ?? 0) + 1);
    }
    for (const id of ids) recordCitation(id, file, unit, expectedFail);
  }
}
for (const file of files.filter((f) => TEST_FILE.test(f))) scanTestFile(file);

// Rules 1 and 3 per statement.
for (const [id, s] of statements) {
  const c = cites.get(id) ?? { tests: 0, expectedFail: 0 };
  if (s.notBuilt) {
    if (c.expectedFail === 0)
      report(
        3,
        s.unit,
        `${id} is (not built) and no expected-failure test names it`,
      );
  } else {
    if (c.tests === 0 && !s.method)
      report(1, s.unit, `${id} has no test and no verification method`);
    if (c.expectedFail > 0)
      report(
        3,
        s.unit,
        `${id} is not marked (not built) but an expected-failure test names it`,
      );
  }
}

// Rule 4: every unit has a set, and its README links the set in the first lines.
for (const unit of units) {
  if (
    unit === '.' ||
    !(workspaceDirs.includes(unit) || existsSync(join(root, unit, 'README.md')))
  )
    continue;
  const set = setOf.get(unit);
  if (!set) {
    report(4, unit, 'has no requirement set');
    continue;
  }
  const readme = join(root, unit, 'README.md');
  if (!existsSync(readme)) continue;
  const head = readFileSync(readme, 'utf8').split('\n').slice(0, 8).join('\n');
  if (!head.includes(`](${set.split('/').at(-1)}`))
    report(
      4,
      unit,
      `README does not link ${set.split('/').at(-1)} in its first lines`,
    );
}

for (const f of serviceListFindings({ root, files, setFiles, statements }))
  report(5, f.unit, f.text);
for (const f of fileListFindings({ root, setFiles })) report(6, f.unit, f.text);
for (const f of missingSections({ root, files, setFiles }))
  report(7, f.unit, f.text);
const specs = specFindings({ root, files, units });
for (const f of specs.findings) report(8, f.unit, f.text);

const key = (f) => `${f.rule}|${f.text}`;
if (process.env.TRACE_JSON) {
  console.log(JSON.stringify(findings.map(key)));
  process.exit(0);
}

// The target's findings, from its tree extracted beside this one. A shallow CI checkout fetches it.
const targetFindings = (() => {
  if (!target) return undefined;
  const git = (...a) =>
    execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' });
  try {
    git('rev-parse', '--verify', '-q', `${target}^{commit}`);
  } catch {
    git('fetch', '-q', '--depth=1', 'origin', target.replace(/^origin\//, ''));
  }
  const ref = (() => {
    try {
      return git('rev-parse', '--verify', '-q', `${target}^{commit}`).trim();
    } catch {
      return 'FETCH_HEAD';
    }
  })();
  const tree = mkdtempSync(join(tmpdir(), 'check-trace-'));
  try {
    execSync(`git -C "${root}" archive ${ref} | tar -x -C "${tree}"`);
    const out = execFileSync(process.execPath, [self, tree], {
      encoding: 'utf8',
      env: { ...process.env, TRACE_JSON: '1' },
      maxBuffer: 64 * 1024 * 1024,
    });
    return new Set(JSON.parse(out));
  } finally {
    rmSync(tree, { recursive: true, force: true });
  }
})();
const added = targetFindings
  ? findings.filter((f) => !targetFindings.has(key(f)))
  : [];
if (target) {
  console.log(`new against ${target}: ${added.length}`);
  for (const f of added) console.log(`  rule ${f.rule} ${f.unit}: ${f.text}`);
}

const BLOCKING = new Set(
  (process.env.TRACE_BLOCKING ?? '2,5,6,8').split(',').map(Number),
);
const byRule = (rule) => findings.filter((f) => f.rule === rule);
const TITLES = {
  1: 'statement without test or method',
  2: 'test cites a missing ID, or an ID is declared twice',
  3: '(not built) and expected-failure test disagree',
  4: 'unit without a set, or README without the set link',
  5: 'service list and service files disagree',
  6: 'file list and code disagree',
  7: 'set without the `## Files` or `## Services` section',
  8: 'file with logic without its spec beside it, or a unit test elsewhere',
};
function printRule(rule) {
  const list = byRule(rule);
  const mode = BLOCKING.has(rule) ? 'FAIL' : 'REPORT';
  console.log(`rule ${rule} ${mode}: ${TITLES[rule]}: ${list.length}`);
  const perUnit = new Map();
  for (const f of list)
    perUnit.set(f.unit, [...(perUnit.get(f.unit) ?? []), f.text]);
  const showTexts = BLOCKING.has(rule) || process.env.TRACE_VERBOSE;
  for (const [unit, texts] of [...perUnit].sort()) {
    console.log(`  ${unit}: ${texts.length}`);
    if (showTexts) for (const t of texts) console.log(`    ${t}`);
  }
  return BLOCKING.has(rule) ? list.length : 0;
}
let blocked = 0;
for (const rule of [1, 2, 3, 4, 5, 6, 7, 8]) blocked += printRule(rule);
const lead = [...untraced].sort();
console.log(
  `untraced tests (leads, not errors): ${lead.reduce((n, [, c]) => n + c, 0)} in ${lead.length} units`,
);
if (process.env.TRACE_VERBOSE)
  for (const [unit, n] of lead) console.log(`  ${unit}: ${n}`);
console.log(
  `unit tests not beside their files yet (leads, not errors): ${specs.pending.length} units: ${specs.pending.join(', ')}`,
);
blocked += added.filter((f) => !BLOCKING.has(f.rule)).length;
console.log(blocked === 0 ? 'PASS' : `FAIL: ${blocked} blocking finding(s)`);
process.exit(blocked === 0 ? 0 : 1);
