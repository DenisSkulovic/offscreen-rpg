// Specification tests for the coverage admission statement of the engineering environment
// ("Every unit meets a coverage floor"). Run: node --test scripts/repo-tools/check-coverage.integration.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const CHECK = new URL('./check-coverage.mjs', import.meta.url).pathname;

// One foundation unit (floor 90/85). `summary` is [covered, total] for lines and for branches;
// undefined leaves the unit without a summary. `target` is main's record for the unit.
const pct = ([covered, total]) => Math.round((covered / total) * 10000) / 100;
const record = ({ lines, branches }) => ({
  lines: pct(lines),
  branches: pct(branches),
  uncoveredLines: lines[1] - lines[0],
  uncoveredBranches: branches[1] - branches[0],
});
const run = ({ summary, target }) => {
  const root = mkdtempSync(join(tmpdir(), 'check-coverage-'));
  const dir = join(root, 'packages/foundation/demo');
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{"scripts":{"test:unit":"x"}}');
  if (summary) {
    mkdirSync(join(dir, 'coverage'));
    const total = Object.fromEntries(
      Object.entries(summary).map(([key, [covered, all]]) => [
        key,
        { covered, total: all, pct: pct([covered, all]) },
      ]),
    );
    writeFileSync(
      join(dir, 'coverage/coverage-summary.json'),
      JSON.stringify({ total }),
    );
  }
  const argv = [CHECK, '--root', root];
  if (target) {
    writeFileSync(
      join(root, 'target.json'),
      JSON.stringify({ 'packages/foundation/demo': target }),
    );
    argv.push('--target-file', join(root, 'target.json'));
  }
  return spawnSync('node', argv, { encoding: 'utf8' });
};

test('a unit that met its floor on the target and falls below it is refused', () => {
  const result = run({
    summary: { lines: [89, 100], branches: [90, 100] },
    target: record({ lines: [95, 100], branches: [90, 100] }),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /below the floor it met on the target/);
});

test('a unit below its floor with more uncovered lines than on the target is refused', () => {
  const result = run({
    summary: { lines: [60, 100], branches: [70, 100] },
    target: record({ lines: [62, 100], branches: [70, 100] }),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /more uncovered/);
});

test('a unit below its floor with no more uncovered code is reported, not refused', () => {
  const result = run({
    summary: { lines: [60, 100], branches: [70, 100] },
    target: record({ lines: [60, 100], branches: [70, 100] }),
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /BELOW FLOOR \(reported\)/);
});

test('a unit below its floor with more uncovered branches than on the target is refused', () => {
  const result = run({
    summary: { lines: [60, 100], branches: [70, 101] },
    target: record({ lines: [60, 100], branches: [70, 100] }),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /more uncovered/);
});

test('a unit below its floor that loses covered code and gains no uncovered code passes', () => {
  // Retiring 40 covered lines lowers the percentage from 60% to 50%; the uncovered 40 stay 40.
  const result = run({
    summary: { lines: [40, 80], branches: [70, 100] },
    target: record({ lines: [80, 120], branches: [70, 100] }),
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /BELOW FLOOR \(reported\)/);
});

test('a unit below its floor that adds uncovered code is refused even when its percentage rises', () => {
  const result = run({
    summary: { lines: [200, 241], branches: [70, 100] },
    target: record({ lines: [60, 100], branches: [70, 100] }),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /more uncovered/);
});

test('the numbers it writes for the target carry the uncovered counts', () => {
  const root = mkdtempSync(join(tmpdir(), 'check-coverage-write-'));
  const dir = join(root, 'packages/foundation/demo');
  mkdirSync(join(dir, 'coverage'), { recursive: true });
  mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, 'package.json'), '{"scripts":{"test:unit":"x"}}');
  writeFileSync(
    join(dir, 'coverage/coverage-summary.json'),
    JSON.stringify({
      total: {
        lines: { covered: 95, total: 100, pct: 95 },
        branches: { covered: 9, total: 10, pct: 90 },
      },
    }),
  );
  const out = join(root, 'out.json');
  spawnSync('node', [CHECK, '--root', root, '--write', out]);
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), {
    'packages/foundation/demo': record({ lines: [95, 100], branches: [9, 10] }),
  });
});

test('a unit with sources and a test script but no summary is refused', () => {
  const result = run({});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no coverage\/coverage-summary\.json/);
});

test('a unit at or above its floor that stays there passes', () => {
  assert.equal(
    run({
      summary: { lines: [96, 100], branches: [91, 100] },
      target: record({ lines: [95, 100], branches: [90, 100] }),
    }).status,
    0,
  );
});
