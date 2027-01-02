import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import * as root from '@offscreen/library';
import * as agentTools from '@offscreen/library/agent-tools';
import * as testing from '@offscreen/library/testing';
import { reading } from '../fixtures/editions.js';

// Post-build check of the public surface through the package's own export map.

test('LIB-14 the root exposes exactly the factory and the codes of the tools', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'LIBRARY_REFUSAL_CODES',
    'createLibraryServices',
  ]);
  assert.deepEqual(root.LIBRARY_REFUSAL_CODES, [
    'not-found',
    'not_available',
    'unknown-library',
    'invalid_query',
    'invalid_cursor',
  ]);
});

const unasked = () => {
  throw new Error('building a definition asked a dependency');
};

test('LIB-14 the factory gives the services `reading` and `changes`', () => {
  const services = root.createLibraryServices({
    reading,
    managed: { readCurrentEdition: unasked, commitEdition: unasked },
  });

  assert.deepEqual(Object.keys(services), ['reading', 'changes']);
});

test('LIB-29 `./agent-tools` exposes exactly the factory of the tools', () => {
  assert.deepEqual(Object.keys(agentTools), ['createLibraryTools']);
});

test('LIB-42 `./testing` exposes exactly the reads in memory', () => {
  assert.deepEqual(Object.keys(testing), ['MemoryLibraryReading']);
});

const argumentsOf = z.object({
  properties: z.record(
    z.string(),
    z.object({ description: z.string().optional() }),
  ),
});

/** The bindings of the four tools; building them reads nothing. */
const bindTools = async () => {
  const tools = agentTools.createLibraryTools(
    { listDocumentsByPathAt: unasked },
    { searchDocumentsAt: unasked },
    {
      findDocument: unasked,
      readVersion: unasked,
      readBegunVersion: unasked,
      listVersions: unasked,
    },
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
  assert.equal(fields.length, 12);
  assert.deepEqual(
    fields.filter(([, description]) => !description),
    [],
  );
});
