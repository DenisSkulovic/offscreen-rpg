// Specification of LIB-29: what each built entry loads. The static imports of the built files are
// followed through the workspace packages by reading them: nothing is run, so the time does not
// grow with the libraries behind them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';

// `from '…'` of an import or re-export, and `import '…'`, as the compiler writes them.
const IMPORTED =
  /^(?:import|export)\s(?:[\w\s{},*$]*?\sfrom\s)?\s*['"]([^'"]+)['"]/gm;

/** What a built entry reaches: every specifier, and every file of this workspace. */
const reachedBy = (entry: string) => {
  const specifiers = new Set<string>();
  const files = new Set([fileURLToPath(new URL(entry, import.meta.url))]);
  // A set visits what is added while it is walked, and each file once.
  for (const file of files) {
    for (const [, specifier = ''] of readFileSync(file, 'utf8').matchAll(
      IMPORTED,
    )) {
      specifiers.add(specifier);
      if (/^(\.|@offscreen\/)/.test(specifier)) {
        files.add(createRequire(file).resolve(specifier));
      }
    }
  }
  return { specifiers: [...specifiers], files: [...files] };
};

// Agents and its model SDK. Zod and Mastra are no sign of it: Document Collections, whose rules
// `.` loads, brings both.
const ofAgents = (specifier: string) =>
  /^(@offscreen\/agents|ai)(\/|$)/.test(specifier);

test('LIB-29 loading `.` loads nothing of Agents, which `./agent-tools` does load', () => {
  const main = reachedBy('../../dist/src/index.js');
  const tools = reachedBy('../../dist/src/agent-tools/index.js');

  // Seeing the service shows that the walk followed what the entry imports.
  assert.ok(
    main.files.some((file) =>
      file.endsWith('/reading/library-reading.service.js'),
    ),
  );
  assert.deepEqual(main.specifiers.filter(ofAgents), []);
  assert.ok(tools.specifiers.some(ofAgents));
});

test('LIB-42 neither `.` nor `./agent-tools` loads the reads in memory, which `./testing` does load', () => {
  const inMemory = (file: string) =>
    file.includes('/library/dist/src/testing/');

  for (const entry of ['index.js', 'agent-tools/index.js']) {
    const { files } = reachedBy(`../../dist/src/${entry}`);
    assert.deepEqual(files.filter(inMemory), [], entry);
  }
  const testing = reachedBy('../../dist/src/testing/index.js');
  assert.ok(testing.files.some(inMemory));
});
