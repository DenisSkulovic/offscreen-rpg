// Specification of AGT-179: what each built entry loads. The static imports of the built files are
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

const ofTheAgent = (specifier: string) =>
  /^((ai|zod)(\/|$)|@(mastra|temporalio)\/)/.test(specifier);
const ofStorage = (specifier: string) =>
  /^(drizzle-orm|pg|@offscreen\/db|@offscreen\/text-versioning)(\/|$)/.test(
    specifier,
  );

test('AGT-179 `./persistence` loads nothing of `ai`, Zod, Mastra or Temporal', () => {
  const persistence = reachedBy('../../dist/src/public/persistence.index.js');

  // Seeing the tables shows that the walk followed what the entry imports.
  assert.ok(persistence.specifiers.some(ofStorage));
  assert.ok(
    persistence.files.some((file) =>
      file.endsWith('/tool-calls/tool-call-run.service.js'),
    ),
  );
  assert.deepEqual(persistence.specifiers.filter(ofTheAgent), []);
});

test('AGT-179 `./turn-wording` loads nothing of `ai`, Zod, Mastra or Temporal', () => {
  const wording = reachedBy('../../dist/src/public/turn-wording.index.js');

  assert.ok(
    wording.files.some((file) => file.endsWith('/turn/turn-wording.rules.js')),
  );
  assert.deepEqual(wording.specifiers.filter(ofTheAgent), []);
});

test('AGT-179 neither `./turn` nor `./composition` loads any storage', () => {
  for (const entry of ['turn', 'composition']) {
    const { specifiers, files } = reachedBy(`../../dist/src/${entry}/index.js`);
    assert.ok(files.length > 1, entry);
    assert.deepEqual(specifiers.filter(ofStorage), [], entry);
    assert.deepEqual(
      files.filter((file) =>
        /\/agents\/dist\/src\/(db|skills|tool-calls)\//.test(file),
      ),
      [],
      entry,
    );
  }
});
