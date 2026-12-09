import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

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
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
    exports: Record<string, { default: string }>;
  };
  const entry = path.resolve(pkg.exports['./schemas']!.default);
  assert.ok(existsSync(entry), 'build the package first');
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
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
      const specifier = (match[1] ?? match[2])!;
      // An allow list: drizzle, pg, node:* and every workspace server entry fail here.
      if (specifier.startsWith('.')) {
        queue.push(path.resolve(path.dirname(file), specifier));
      } else if (SHARED.has(specifier)) {
        queue.push(SHARED.get(specifier)!);
      } else {
        assert.equal(specifier, 'zod', `${file} imports ${specifier}`);
      }
    }
  }
});
