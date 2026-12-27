import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { test } from 'vitest';
import { z } from 'zod';
import * as root from '@offscreen/library';
import * as agentTools from '@offscreen/library/agent-tools';
import { reading } from '../fixtures/editions.js';

// Post-build check of the public surface through the package's own export map.

const load = createRequire(import.meta.url);

/** Every module Node loads for one of the built entries. */
const loadedBy = (entry: string) => {
  const loaded: string[] = [];
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context);
      loaded.push(result.url);
      return result;
    },
  });
  try {
    // Node's own loader, which the hook sees; `import` here would go through Vite's.
    load(entry);
  } finally {
    hooks.deregister();
  }
  return loaded;
};

const ofAgents = (url: string) =>
  /\/(ai\/agents|node_modules\/(@mastra\/[^/]+|ai|zod))\//.test(url);

test('LIB-29 loading `.` loads nothing of Agents, which `./agent-tools` does load', () => {
  const main = loadedBy('../../dist/src/index.js');
  const tools = loadedBy('../../dist/src/agent-tools/index.js');

  assert.ok(main.some((url) => url.endsWith('/library/dist/src/index.js')));
  assert.deepEqual(main.filter(ofAgents), []);
  assert.ok(tools.some(ofAgents));
});

test('LIB-14 the root exposes exactly the factory', () => {
  assert.deepEqual(Object.keys(root).sort(), ['createLibraryServices']);
});

test('LIB-14 the factory gives the service `reading`', () => {
  assert.deepEqual(Object.keys(root.createLibraryServices(reading)), [
    'reading',
  ]);
});

test('LIB-29 `./agent-tools` exposes exactly the factory of the tools', () => {
  assert.deepEqual(Object.keys(agentTools), ['createLibraryTools']);
});

const argumentsOf = z.object({
  properties: z.record(
    z.string(),
    z.object({ description: z.string().optional() }),
  ),
});

const unasked = () => {
  throw new Error('building a definition asked a dependency');
};

/** The bindings of the four tools; building them reads nothing. */
const bindTools = async () => {
  const tools = agentTools.createLibraryTools(
    {
      listDocumentsByPathAt: unasked,
      readDocumentAt: unasked,
    },
    { searchDocumentsAt: unasked },
    { findDocument: unasked, findEditionVersions: unasked },
    { inSnapshot: unasked },
  );
  const scope = {
    own: { collectionId: 'library', edition: 0 },
    references: [],
  };
  const bindings = await Promise.all(tools.map((tool) => tool.bind(scope)));
  return bindings.flat();
};

test('LIB-17 the tools are the list, the search, the read and the history, each a read', async () => {
  const bindings = await bindTools();

  assert.deepEqual(
    bindings.map(({ name, kind }) => [name, kind]),
    [
      ['library_list', 'read'],
      ['library_search', 'read'],
      ['library_read', 'read'],
      ['library_history', 'read'],
    ],
  );
});

test('LIB-25 every field of every tool is described', async () => {
  const bindings = await bindTools();

  const fields = bindings.flatMap(({ name, definition }) =>
    Object.entries(
      argumentsOf.parse(z.toJSONSchema(definition.inputSchema)).properties,
    ).map(([field, { description }]) => [`${name}.${field}`, description]),
  );
  assert.equal(fields.length, 11);
  assert.deepEqual(
    fields.filter(([, description]) => !description),
    [],
  );
});
