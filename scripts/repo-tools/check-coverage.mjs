// Coverage admission. Reads every unit's coverage/coverage-summary.json (written by the unit's
// `test:unit` script) and applies the floors of the engineering environment. The floors live
// here and nowhere else; this file is a protected control.
//
// Usage: node scripts/repo-tools/check-coverage.mjs [--root <dir>] [--target-file <json>] [--write <json>]
//   --target-file  unit -> {lines, branches, uncoveredLines, uncoveredBranches} of the target
//                  (main); without it only missing
//                  summaries are refused and units below their floor are reported
//   --write        write the current numbers in that format
// Refuses: a unit at or above its floor on the target that falls below it; a unit below its
// floor with more uncovered lines or more uncovered branches than on the target; a unit with a
// src/ and a test:unit script but no summary. A unit below its floor with no more uncovered code is
// reported, never allowed by a record.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const FLOORS = [
  { prefix: 'packages/foundation/', lines: 90, branches: 85 },
  { prefix: 'packages/commerce/', lines: 90, branches: 85 },
  { prefix: 'packages/domain/', lines: 85, branches: 75 },
  { prefix: 'packages/platform/', lines: 85, branches: 75 },
  { prefix: 'packages/ai/', lines: 85, branches: 75 },
  { prefix: 'packages/web/', lines: 80, branches: 70 },
  { prefix: 'apps/', lines: 70, branches: 60 },
  { prefix: 'tools/', lines: 70, branches: 60 },
];

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};
const root = path.resolve(option('--root') ?? process.cwd());
const targetFile = option('--target-file');
const writeFile = option('--write');

const unitDirs = () =>
  [
    'apps',
    'tools',
    'packages/foundation',
    'packages/commerce',
    'packages/domain',
    'packages/platform',
    'packages/ai',
    'packages/web',
  ].flatMap((parent) => {
    const base = path.join(root, parent);
    return existsSync(base)
      ? readdirSync(base).map((name) => `${parent}/${name}`)
      : [];
  });

const target =
  targetFile && existsSync(targetFile)
    ? JSON.parse(readFileSync(targetFile, 'utf8'))
    : undefined;
if (targetFile && !target)
  console.log(`No target numbers at ${targetFile}; reporting only.`);

const current = {};
const refusals = [];
const rows = [];
for (const unit of unitDirs()) {
  const manifest = path.join(root, unit, 'package.json');
  if (!existsSync(manifest) || !existsSync(path.join(root, unit, 'src')))
    continue;
  if (!JSON.parse(readFileSync(manifest, 'utf8')).scripts?.['test:unit'])
    continue;
  const summary = path.join(root, unit, 'coverage', 'coverage-summary.json');
  if (!existsSync(summary)) {
    refusals.push(
      `${unit}: no coverage/coverage-summary.json; its test:unit script must write one`,
    );
    continue;
  }
  const { total } = JSON.parse(readFileSync(summary, 'utf8'));
  const now = {
    lines: total.lines.pct,
    branches: total.branches.pct,
    uncoveredLines: total.lines.total - total.lines.covered,
    uncoveredBranches: total.branches.total - total.branches.covered,
  };
  current[unit] = now;
  const floor = FLOORS.find((entry) => `${unit}/`.startsWith(entry.prefix));
  const meets = (n) => n.lines >= floor.lines && n.branches >= floor.branches;
  const before = target?.[unit];
  let status = meets(now) ? 'meets floor' : 'BELOW FLOOR (reported)';
  if (target) {
    if (meets(now)) {
      // fine
    } else if (!before || meets(before)) {
      status = 'REFUSED: below its floor';
      refusals.push(
        `${unit}: lines ${now.lines}/${floor.lines}, branches ${now.branches}/${floor.branches} is below the floor${before ? ' it met on the target' : ' and the target has no numbers for it'}`,
      );
    } else if (
      // A unit's record without uncovered counts has nothing to compare, so it refuses nothing.
      now.uncoveredLines > before.uncoveredLines ||
      now.uncoveredBranches > before.uncoveredBranches
    ) {
      status = 'REFUSED: more uncovered';
      refusals.push(
        `${unit}: below its floor with more uncovered code than the target (uncovered lines ${before.uncoveredLines} to ${now.uncoveredLines}, branches ${before.uncoveredBranches} to ${now.uncoveredBranches})`,
      );
    }
  }
  rows.push({ unit, now, floor, status });
}

console.log(
  'unit'.padEnd(46),
  'lines'.padStart(7),
  'branches'.padStart(9),
  '  floor     status',
);
for (const { unit, now, floor, status } of rows) {
  console.log(
    unit.padEnd(46),
    String(now.lines).padStart(7),
    String(now.branches).padStart(9),
    `  ${floor.lines}/${floor.branches}`.padEnd(9),
    status,
  );
}
if (writeFile)
  writeFileSync(writeFile, `${JSON.stringify(current, null, 2)}\n`);
if (refusals.length > 0) {
  console.error(
    `\nCoverage refused:\n${refusals.map((line) => `- ${line}`).join('\n')}`,
  );
  process.exit(1);
}
