import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { must } from '../fixtures/must.js';

const pkgSchema = z.object({
  exports: z.record(z.string(), z.object({ default: z.string() })),
});

const SPECIFIER =
  /\b(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]|\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]/g;

/** The one workspace entry allowed; its closure is walked too. */
const STORYTELLER = '@offscreen/storyteller/schemas';
const STORYTELLER_ENTRY = path.resolve(
  '../storyteller/dist/src/schemas/storyteller.schema.js',
);

test('the built ./schemas closure reaches zod and its own pure modules only', () => {
  const pkg = pkgSchema.parse(JSON.parse(readFileSync('package.json', 'utf8')));
  const entry = path.resolve(must(pkg.exports['./schemas']).default);
  assert.ok(existsSync(entry), 'build the package first');
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = must(queue.pop());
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
      const specifier = must(match[1] ?? match[2]);
      // An allow list: drizzle, pg, node:* and every workspace server entry fail here.
      if (specifier.startsWith('.')) {
        queue.push(path.resolve(path.dirname(file), specifier));
      } else if (specifier === STORYTELLER) {
        queue.push(STORYTELLER_ENTRY);
      } else {
        assert.equal(specifier, 'zod', `${file} imports ${specifier}`);
      }
    }
  }
});
