// Specification tests for the coverage admission statement of the engineering environment
// ("Every unit meets a coverage floor"). Run: node --test scripts/repo-tools/check-coverage.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const CHECK = new URL('./check-coverage.mjs', import.meta.url).pathname;

// One foundation unit (floor 90/85); `summary` undefined leaves it without a summary.
const run = ({ summary, target }) => {
  const root = mkdtempSync(join(tmpdir(), 'check-coverage-'));
  const dir = join(root, 'packages/foundation/demo');
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{"scripts":{"test":"x"}}');
  if (summary) {
    mkdirSync(join(dir, 'coverage'));
    writeFileSync(
      join(dir, 'coverage/coverage-summary.json'),
      JSON.stringify({
        total: { lines: { pct: summary[0] }, branches: { pct: summary[1] } },
      }),
    );
  }
  const argv = [CHECK, '--root', root];
  if (target) {
    writeFileSync(
      join(root, 'target.json'),
      JSON.stringify({
        'packages/foundation/demo': { lines: target[0], branches: target[1] },
      }),
    );
    argv.push('--target-file', join(root, 'target.json'));
  }
  return spawnSync('node', argv, { encoding: 'utf8' });
};

test('a unit that met its floor on the target and falls below it is refused', () => {
  const result = run({ summary: [89, 90], target: [95, 90] });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /below the floor it met on the target/);
});

test('a unit below its floor whose coverage drops against the target is refused', () => {
  const result = run({ summary: [60, 70], target: [62, 70] });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /lower than the target/);
});

test('a unit below its floor that does not drop is reported, not refused', () => {
  const result = run({ summary: [60, 70], target: [60, 70] });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /BELOW FLOOR \(reported\)/);
});

test('a unit with sources and a test script but no summary is refused', () => {
  const result = run({});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no coverage\/coverage-summary\.json/);
});

test('a unit at or above its floor that stays there passes', () => {
  assert.equal(run({ summary: [96, 91], target: [95, 90] }).status, 0);
});
