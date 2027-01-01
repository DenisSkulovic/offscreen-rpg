// Specification: `library_list` (LIB-17, LIB-20, LIB-28).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { LibraryListTool } from './library-list.tool.js';
import { bound, toolScope } from '../../test/fixtures/bound-tool.js';

it('LIB-17 LIB-20 LIB-28 lists for this turn’s scope with what was asked, and refuses an argument past its bound', async () => {
  const asked: unknown[] = [];
  const page = { entries: [{ path: 'a' }], next: 'a' };
  const { binding, call } = await bound(
    new LibraryListTool({
      listDocuments: (scope, input) => {
        asked.push([scope, input]);
        return Promise.resolve(page);
      },
    }),
  );
  assert.equal(binding.name, 'library_list');
  assert.equal(binding.kind, 'read');
  // LIB-20: the model is promised no version.
  assert.doesNotMatch(JSON.stringify(binding.definition), /version/);
  // LIB-28: every argument at its own bound, in the characters that take the most bytes in JSON.
  const inputs = [
    {
      library: '\u0001'.repeat(200),
      prefix: '\u0001'.repeat(1000),
      cursor: '\u0001'.repeat(1000),
    },
    {},
  ];
  for (const input of inputs) {
    assert.deepEqual(await call(input), { kind: 'ok', output: page });
  }
  for (const refused of [
    { library: 'l'.repeat(201) },
    { prefix: 'p'.repeat(1001) },
    { cursor: 'c'.repeat(1001) },
    { edition: 9 },
  ]) {
    assert.notEqual((await call(refused)).kind, 'ok');
  }
  assert.deepEqual(
    asked,
    inputs.map((input) => [toolScope, input]),
  );
});
