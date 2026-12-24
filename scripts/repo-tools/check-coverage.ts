// Coverage admission. Reads every unit's coverage/coverage-summary.json (written by the unit's
// `test:unit` script) and applies the floors of the engineering environment. The floors live
// here and nowhere else; this file is a protected control.
//
// Usage: node scripts/repo-tools/check-coverage.ts [--root <dir>] [--target-file <json>] [--write <json>]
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

import { z } from 'zod';

const FLOORS = [
  { prefix: 'apps/', lines: 70, branches: 60 },
  { prefix: 'tools/', lines: 70, branches: 60 },
  { prefix: 'packages/foundation/', lines: 90, branches: 85 },
  { prefix: 'packages/commerce/', lines: 90, branches: 85 },
  { prefix: 'packages/domain/', lines: 85, branches: 75 },
  { prefix: 'packages/platform/', lines: 85, branches: 75 },
  { prefix: 'packages/ai/', lines: 85, branches: 75 },
  { prefix: 'packages/web/', lines: 80, branches: 70 },
];

// A summary that measured no file says so instead of giving a percentage.
const percentageSchema = z.union([
  z.number(),
  z.literal('Unknown').transform(() => 0),
]);
const countsSchema = z.object({
  covered: z.number(),
  total: z.number(),
  pct: percentageSchema,
});
const summarySchema = z.object({
  total: z.object({ lines: countsSchema, branches: countsSchema }),
});
const manifestSchema = z.object({
  scripts: z.record(z.string(), z.string()).default({}),
});
const numbersSchema = z.object({
  lines: percentageSchema,
  branches: percentageSchema,
  // A record without uncovered counts has nothing to compare, so it refuses nothing.
  uncoveredLines: z.number().default(Infinity),
  uncoveredBranches: z.number().default(Infinity),
});
const targetSchema = z.record(z.string(), numbersSchema);
type Numbers = z.infer<typeof numbersSchema>;
type Floor = (typeof FLOORS)[number];

const readJson = <T>(file: string, schema: z.ZodType<T>): T =>
  schema.parse(JSON.parse(readFileSync(file, 'utf8')));

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};
const root = path.resolve(option('--root') ?? process.cwd());
const targetFile = option('--target-file');
const writeFile = option('--write');

/** Every folder that may hold a unit, with the floor of its kind. */
const units = FLOORS.flatMap((floor) => {
  const base = path.join(root, floor.prefix);
  return existsSync(base)
    ? readdirSync(base).map((name) => ({ unit: floor.prefix + name, floor }))
    : [];
});
/** A unit whose coverage counts: a workspace with sources and unit tests. */
const isMeasured = (unit: string): boolean => {
  const manifest = path.join(root, unit, 'package.json');
  return (
    existsSync(manifest) &&
    existsSync(path.join(root, unit, 'src')) &&
    Boolean(readJson(manifest, manifestSchema).scripts['test:unit'])
  );
};

function numbersOf(summary: string): Numbers {
  const { lines, branches } = readJson(summary, summarySchema).total;
  return {
    lines: lines.pct,
    branches: branches.pct,
    uncoveredLines: lines.total - lines.covered,
    uncoveredBranches: branches.total - branches.covered,
  };
}
const meets = (n: Numbers, floor: Floor): boolean =>
  n.lines >= floor.lines && n.branches >= floor.branches;

/** Why a unit below its floor is refused, or undefined when it is only reported. */
function refusal(
  now: Numbers,
  before: Numbers | undefined,
  floor: Floor,
): { status: string; reason: string } | undefined {
  if (!before || meets(before, floor)) {
    return {
      status: 'REFUSED: below its floor',
      reason: `lines ${String(now.lines)}/${String(floor.lines)}, branches ${String(now.branches)}/${String(floor.branches)} is below the floor${before ? ' it met on the target' : ' and the target has no numbers for it'}`,
    };
  }
  if (
    now.uncoveredLines > before.uncoveredLines ||
    now.uncoveredBranches > before.uncoveredBranches
  ) {
    return {
      status: 'REFUSED: more uncovered',
      reason: `below its floor with more uncovered code than the target (uncovered lines ${String(before.uncoveredLines)} to ${String(now.uncoveredLines)}, branches ${String(before.uncoveredBranches)} to ${String(now.uncoveredBranches)})`,
    };
  }
  return undefined;
}

const target =
  targetFile && existsSync(targetFile)
    ? readJson(targetFile, targetSchema)
    : undefined;
if (targetFile && !target) {
  console.log(`No target numbers at ${targetFile}; reporting only.`);
}

const current: Record<string, Numbers> = {};
const refusals: string[] = [];
const rows: { unit: string; now: Numbers; floor: Floor; status: string }[] = [];
for (const { unit, floor } of units.filter((each) => isMeasured(each.unit))) {
  const summary = path.join(root, unit, 'coverage', 'coverage-summary.json');
  if (!existsSync(summary)) {
    refusals.push(
      `${unit}: no coverage/coverage-summary.json; its test:unit script must write one`,
    );
    continue;
  }
  const now = numbersOf(summary);
  current[unit] = now;
  const isMet = meets(now, floor);
  const refused =
    target && !isMet ? refusal(now, target[unit], floor) : undefined;
  if (refused) {
    refusals.push(`${unit}: ${refused.reason}`);
  }
  const reported = isMet ? 'meets floor' : 'BELOW FLOOR (reported)';
  rows.push({ unit, now, floor, status: refused?.status ?? reported });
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
    `  ${String(floor.lines)}/${String(floor.branches)}`.padEnd(9),
    status,
  );
}
if (writeFile) {
  writeFileSync(writeFile, `${JSON.stringify(current, null, 2)}\n`);
}
if (refusals.length > 0) {
  console.error(
    `\nCoverage refused:\n${refusals.map((line) => `- ${line}`).join('\n')}`,
  );
  process.exit(1);
}
