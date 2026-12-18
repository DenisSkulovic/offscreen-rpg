import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

// Walks the emitted JavaScript, so type-only imports are already gone. Relative imports are
// followed; the only packages a Workflow may reach are the two below, and the Agents turn
// core is followed too. Core modules, SQL and provider packages are therefore violations.
const SDK = '@temporalio/workflow';
const TURN_CORE = '@offscreen/agents/turn';
const BUILD_SRC = join(__dirname, '../../../src/legacy');

function closure(roots: readonly string[]) {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const violations = new Set<string>();
  const queue = [...roots];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    const { importedFiles } = ts.preProcessFile(
      readFileSync(file, 'utf8'),
      true,
      true,
    );
    for (const { fileName } of importedFiles) {
      if (!fileName.startsWith('.')) {
        packages.add(fileName);
        if (fileName === SDK) {
          continue;
        }
        if (fileName !== TURN_CORE) {
          violations.add(fileName);
          continue;
        }
      }
      queue.push(createRequire(file).resolve(fileName));
    }
  }
  return { files: [...seen], packages, violations: [...violations].sort() };
}

test('Workflow modules reach no core, SQL or provider module', () => {
  const dir = join(BUILD_SRC, 'workflows');
  const roots = readdirSync(dir)
    .filter((name) => name.endsWith('.js'))
    .map((name) => join(dir, name));
  assert.ok(roots.includes(join(dir, 'index.js')));
  const found = closure(roots);
  assert.deepEqual(found.violations, []);
  assert.ok(found.packages.has(SDK));
  assert.ok(
    !found.files.some((file) => file.startsWith(join(BUILD_SRC, 'activities'))),
  );
});

test('the walk reports what a Workflow must not import', () => {
  // `writing/compose` is the database composition of the writer.
  const { violations } = closure([join(BUILD_SRC, 'writing/compose.js')]);
  for (const name of ['drizzle-orm', 'node:crypto']) {
    assert.ok(violations.includes(name), name);
  }
});
