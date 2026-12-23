// Specification: `library_search` (SP-54, SP-56).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { LibrarySearchTool } from './library-search.tool.js';
import { bound, toolScope } from '../../test/fixtures/bound-tool.js';

it('SP-54 SP-56 SP-232 searches for this turn’s scope, finding nothing is an empty list, and a blank or over-long query is refused', async () => {
  const asked: unknown[] = [];
  const { binding, call } = await bound(
    new LibrarySearchTool({
      searchDocuments: (scope, input) => {
        asked.push([scope, input]);
        return Promise.resolve({ matches: [] });
      },
    }),
  );
  assert.equal(binding.name, 'library_search');
  assert.equal(binding.kind, 'read');
  // SP-232: every argument at its own bound, in the characters that take the most bytes in JSON.
  const input = { query: '\u0001'.repeat(1000), library: '\u0001'.repeat(200) };
  assert.deepEqual(await call(input), {
    kind: 'ok',
    output: { matches: [] },
  });
  for (const refused of [
    { query: '' },
    { query: 'q'.repeat(1001) },
    { query: 'q', library: 'l'.repeat(201) },
  ]) {
    assert.notEqual((await call(refused)).kind, 'ok');
  }
  assert.deepEqual(asked, [[toolScope, input]]);
});
