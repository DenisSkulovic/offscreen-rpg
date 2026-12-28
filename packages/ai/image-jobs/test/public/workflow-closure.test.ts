// Specification test of IMJ-73. The built `./workflows` entry is read, not loaded: whether loading
// it resolves anything depends on what another test of the same process has loaded before.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'vitest';

const { resolve } = createRequire(import.meta.url);

// `from '…'` of an import or re-export, `import '…'` and `import('…')`, as the compiler writes them.
const IMPORTED =
  /^(?:import|export)\s(?:[\w\s{},*$]*?\sfrom\s)?\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gm;

test('IMJ-73 the ./workflows entry loads no runtime code but Temporal’s Workflow library', () => {
  const entry = readFileSync(
    resolve('@offscreen/image-jobs/workflows'),
    'utf8',
  );
  const imported = [...entry.matchAll(IMPORTED)].map(
    ([, named, dynamic]) => named ?? dynamic,
  );
  // It imports no other file of the package, so this is all that it reaches here.
  assert.deepEqual(imported, ['@temporalio/workflow']);
});
