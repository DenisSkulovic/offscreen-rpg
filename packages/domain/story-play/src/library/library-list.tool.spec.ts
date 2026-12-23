// Specification: `library_list` (SP-54, SP-55, SP-229).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { LibraryListTool } from './library-list.tool.js';
import { bound, toolScope } from '../../test/fixtures/bound-tool.js';

it('SP-54 SP-55 lists for this turn’s scope with what was asked, and refuses an argument past its bound', async () => {
  const asked: unknown[] = [];
  const page = { entries: [{ path: 'a', version: 'v' }], next: 'a' };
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
  // One argument at a time: together they pass the call's size bound.
  const inputs = [
    { library: 'l'.repeat(200) },
    { prefix: 'p'.repeat(1000) },
    { cursor: 'c'.repeat(1000) },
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
