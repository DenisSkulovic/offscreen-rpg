// Specification test of docs/system/engineering-environment.md, invariant "Unit tests are instant":
// every unit's `test` script runs its cases under the shared limit of @offscreen/config.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const COMMAND = 'node node_modules/@offscreen/config/bin/unit-test.mjs';
// Their slow cases are fixed in a change of their own; this list goes with it.
const NOT_YET = new Set(['apps/api', 'apps/worker']);

const units = globSync(['apps/*', 'packages/*/*', 'tools/*'])
  .filter((unit) => unit !== 'packages/foundation/config')
  .flatMap((unit) => {
    let manifest;
    try {
      manifest = readFileSync(path.join(unit, 'package.json'), 'utf8');
    } catch {
      return [];
    }
    const { scripts = {} } = JSON.parse(manifest);
    return scripts.test ? [{ unit, scripts }] : [];
  });

for (const { unit, scripts } of units) {
  test(
    `the unit tests of ${unit} run under the limit`,
    { todo: NOT_YET.has(unit) },
    () => {
      const run = scripts['test:run'] ?? scripts.test;
      assert.doesNotMatch(run, /node --test/);
      if (run.includes('vitest')) {
        const config = readFileSync(
          path.join(unit, 'vitest.config.ts'),
          'utf8',
        );
        assert.match(config, /\.\.\.unitTests/);
      } else assert.ok(run.includes(COMMAND), run);
    },
  );
}

test('pnpm check runs the integration tests that need no started service', () => {
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.match(scripts.check, / test:local /);
  assert.ok(
    'test:local' in JSON.parse(readFileSync('turbo.json', 'utf8')).tasks,
  );
});
