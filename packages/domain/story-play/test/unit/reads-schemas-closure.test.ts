import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';

const SPECIFIER =
  /\b(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]|\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]/g;

/** The only workspace entries allowed; their closures are walked too. */
const SHARED = new Map(
  ['stories', 'storyteller'].map((name) => [
    `@offscreen/${name}/schemas`,
    path.resolve('..', name, 'dist/src/schemas.js'),
  ]),
);

test('the built ./schemas closure reaches zod and its own pure modules only', () => {
  const pkg = z
    .object({
      exports: z.record(z.string(), z.object({ default: z.string() })),
    })
    .parse(JSON.parse(readFileSync('package.json', 'utf8')));
  const schemasExport = pkg.exports['./schemas'];
  assert.ok(schemasExport);
  const entry = path.resolve(schemasExport.default);
  assert.ok(existsSync(entry), 'build the package first');
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop();
    assert.ok(file);
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    // No database path: drizzle tables live under `db/`.
    assert.doesNotMatch(file, /[\\/]db[\\/]/);
    const source = readFileSync(file, 'utf8').replace(
      /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
      '',
    );
    for (const match of source.matchAll(SPECIFIER)) {
      const specifier = match[1] ?? match[2];
      assert.ok(specifier);
      // An allow list: drizzle, pg, node:* and every workspace server entry fail here.
      if (specifier.startsWith('.')) {
        queue.push(path.resolve(path.dirname(file), specifier));
      } else if (SHARED.has(specifier)) {
        const shared = SHARED.get(specifier);
        assert.ok(shared);
        queue.push(shared);
      } else {
        assert.equal(specifier, 'zod', `${file} imports ${specifier}`);
      }
    }
  }
});
