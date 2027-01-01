// Specification: `library_history` (LIB-22, LIB-28, LIB-45).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { LibraryHistoryTool } from './library-history.tool.js';
import { bound, toolScope } from '../../test/fixtures/bound-tool.js';

it('LIB-22 LIB-28 reads the versions of the named document for this turn’s scope, and refuses a path or a Library name past its bound', async () => {
  const asked: unknown[] = [];
  const page = {
    versions: [{ fromEdition: 1, path: 'a', title: 'a' }],
    next: '1',
  };
  const { binding, call } = await bound(
    new LibraryHistoryTool({
      readVersions: (scope, input) => {
        asked.push([scope, input]);
        return Promise.resolve(page);
      },
    }),
  );
  assert.equal(binding.name, 'library_history');
  assert.equal(binding.kind, 'read');
  // LIB-22, LIB-25: the model is told what to do with an edition.
  assert.match(
    JSON.stringify(binding.definition.description),
    /fromEdition, which library_read takes/,
  );
  // LIB-25: a version lists the path it had then, which another document may have by now.
  assert.match(
    JSON.stringify(binding.definition.description),
    /with the path you gave here, also where a version lists another/,
  );
  // LIB-28: every argument at its own bound, in the characters that take the most bytes in JSON.
  const inputs = [
    {
      path: '\u0001'.repeat(1000),
      library: '\u0001'.repeat(200),
      cursor: '\u0001'.repeat(1000),
    },
    { path: 'a' },
  ];
  for (const input of inputs) {
    assert.deepEqual(await call(input), { kind: 'ok', output: page });
  }
  for (const refused of [
    { path: '' },
    { path: 'p'.repeat(1001) },
    { path: 'a', library: 'l'.repeat(201) },
    { path: 'a', storyId: 'other' },
    { path: 'a', cursor: 'c'.repeat(1001) },
  ]) {
    assert.notEqual((await call(refused)).kind, 'ok');
  }
  assert.deepEqual(
    asked,
    inputs.map((input) => [toolScope, input]),
  );
});
