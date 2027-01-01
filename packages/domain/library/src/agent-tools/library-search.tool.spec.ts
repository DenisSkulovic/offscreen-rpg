// Specification: `library_search` (LIB-24, LIB-28).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { LibrarySearchTool } from './library-search.tool.js';
import { bound, toolScope } from '../../test/fixtures/bound-tool.js';

it('LIB-24 LIB-25 LIB-28 searches for this turn’s scope, finding nothing is an empty list, and a blank or over-long query is refused', async () => {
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
  // LIB-25: the model is told how words are compared and what an incomplete answer means.
  const { description } = binding.definition;
  assert.ok(typeof description === 'string');
  // LIB-24: the model is promised no version.
  assert.doesNotMatch(description, /version/);
  for (const told of [
    /any of the words; those with more of them come first/,
    /a word of 3 letters or more also finds longer words that begin with it/,
    /leave off its ending/,
    /no operators/,
  ]) {
    assert.match(description, told);
  }
  assert.match(
    description,
    /incomplete: matches may be missing, even all of them; search again with fewer, rarer words/,
  );
  // LIB-28: every argument at its own bound, in the characters that take the most bytes in JSON.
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
