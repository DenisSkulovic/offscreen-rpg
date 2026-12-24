// Specification tests for the coverage admission statement of the engineering environment
// ("Every unit meets a coverage floor"), on a throwaway repository with one foundation unit
// (floor 90/85).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { onTestFinished, test } from 'vitest';

const CHECK = resolve(import.meta.dirname, 'check-coverage.ts');
const UNIT = 'packages/foundation/demo';

type Counts = readonly [covered: number, total: number];
type Coverage = Readonly<{ lines: Counts; branches: Counts }>;

const pct = ([covered, total]: Counts): number =>
  Math.round((covered / total) * 10000) / 100;
const counts = ([covered, total]: Counts) => ({
  covered,
  total,
  pct: pct([covered, total]),
});
/** What the check writes for a unit, and what it compares the unit with. */
const recordOf = ({ lines, branches }: Coverage) => ({
  lines: pct(lines),
  branches: pct(branches),
  uncoveredLines: lines[1] - lines[0],
  uncoveredBranches: branches[1] - branches[0],
});

/** Runs the check on the unit's summary, if it has one, against main's record of the unit. */
function run({ summary, main }: { summary?: Coverage; main?: Coverage }) {
  const root = mkdtempSync(join(tmpdir(), 'check-coverage-'));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const written = join(root, 'written.json');
  const args = ['--root', root, '--write', written];
  mkdirSync(join(root, UNIT, 'src'), { recursive: true });
  writeFileSync(
    join(root, UNIT, 'package.json'),
    '{"scripts":{"test:unit":"x"}}',
  );
  if (summary) {
    const total = {
      lines: counts(summary.lines),
      branches: counts(summary.branches),
    };
    mkdirSync(join(root, UNIT, 'coverage'));
    writeFileSync(
      join(root, UNIT, 'coverage/coverage-summary.json'),
      JSON.stringify({ total }),
    );
  }
  if (main) {
    const target = join(root, 'target.json');
    writeFileSync(target, JSON.stringify({ [UNIT]: recordOf(main) }));
    args.push('--target-file', target);
  }
  const result = spawnSync(process.execPath, [CHECK, ...args], {
    encoding: 'utf8',
  });
  return {
    ...result,
    written: (): unknown => JSON.parse(readFileSync(written, 'utf8')),
  };
}

test.each<{ title: string; summary?: Coverage; main?: Coverage; why: RegExp }>([
  {
    title: 'a unit that met its floor on the target and falls below it',
    summary: { lines: [89, 100], branches: [90, 100] },
    main: { lines: [95, 100], branches: [90, 100] },
    why: /below the floor it met on the target/,
  },
  {
    title:
      'a unit below its floor with more uncovered lines than on the target',
    summary: { lines: [60, 100], branches: [70, 100] },
    main: { lines: [62, 100], branches: [70, 100] },
    why: /more uncovered/,
  },
  {
    title:
      'a unit below its floor with more uncovered branches than on the target',
    summary: { lines: [60, 100], branches: [70, 101] },
    main: { lines: [60, 100], branches: [70, 100] },
    why: /more uncovered/,
  },
  {
    title:
      'a unit below its floor that adds uncovered code, even when its percentage rises,',
    summary: { lines: [200, 241], branches: [70, 100] },
    main: { lines: [60, 100], branches: [70, 100] },
    why: /more uncovered/,
  },
  {
    title: 'a unit with sources and a test script but no summary',
    why: /no coverage\/coverage-summary\.json/,
  },
])('$title is refused', ({ why, ...unit }) => {
  const { status, stderr } = run(unit);
  assert.equal(status, 1);
  assert.match(stderr, why);
});

test('a unit below its floor that loses covered code and gains no uncovered code passes', () => {
  // Retiring 40 covered lines lowers the percentage from 60% to 50%; the uncovered 40 stay 40.
  const { status, stdout } = run({
    summary: { lines: [40, 80], branches: [70, 100] },
    main: { lines: [80, 120], branches: [70, 100] },
  });
  assert.equal(status, 0);
  assert.match(stdout, /BELOW FLOOR \(reported\)/);
});

test('a unit at or above its floor that stays there passes', () => {
  const { status, stdout } = run({
    summary: { lines: [96, 100], branches: [91, 100] },
    main: { lines: [95, 100], branches: [90, 100] },
  });
  assert.equal(status, 0);
  assert.match(stdout, /meets floor/);
});

test('the numbers it writes for the target carry the uncovered counts', () => {
  const summary: Coverage = { lines: [95, 100], branches: [9, 10] };
  assert.deepEqual(run({ summary }).written(), { [UNIT]: recordOf(summary) });
});
