// Specification: `library_read` (LIB-21, LIB-27, LIB-28).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { z } from 'zod';
import { LibraryReadTool } from './library-read.tool.js';
import { bound, toolScope } from '../../test/fixtures/bound-tool.js';

const inputOf = ({ inputSchema }: { inputSchema?: unknown }) => {
  assert.ok(inputSchema instanceof z.ZodType);
  return inputSchema;
};

function reading(text: string) {
  const asked: unknown[] = [];
  const tool = new LibraryReadTool({
    readDocument: (scope, input) => {
      asked.push([scope, input]);
      // What the service knows beyond the answer stays with it.
      return Promise.resolve({
        documentId: 'd',
        path: 'a.md',
        text,
      });
    },
  });
  return { asked, tool };
}

it('LIB-21 LIB-27 answers one page of the version asked for, with where the rest starts, and the offset reads on', async () => {
  const { asked, tool } = reading(`${'a'.repeat(10_000)}rest`);
  const { binding, call } = await bound(tool);
  assert.equal(binding.name, 'library_read');
  assert.equal(binding.kind, 'read');
  // LIB-25: the model is told what the edition argument is.
  assert.match(
    JSON.stringify(z.toJSONSchema(inputOf(binding.definition))),
    /A fromEdition of library_history/,
  );
  // Every argument at its own bound, in the characters that take the most bytes in JSON.
  const input = {
    path: '\u0001'.repeat(1000),
    library: '\u0001'.repeat(200),
    fromEdition: 999_999_999,
  };
  assert.deepEqual(await call(input), {
    kind: 'ok',
    output: {
      path: 'a.md',
      text: 'a'.repeat(10_000),
      next: 10_000,
    },
  });
  assert.deepEqual(await call({ path: 'a.md', offset: 10_000 }), {
    kind: 'ok',
    output: { path: 'a.md', text: 'rest' },
  });
  assert.deepEqual(asked[0], [toolScope, input]);
});

it('LIB-27 a page never ends inside a character', async () => {
  const text = `a${'\u{1F600}'.repeat(5000)}`;
  const { call } = await bound(reading(text).tool);
  assert.deepEqual(await call({ path: 'a.md' }), {
    kind: 'ok',
    output: {
      path: 'a.md',
      text: text.slice(0, 9999),
      next: 9999,
    },
  });
});

it('LIB-28 refuses a blank or over-long path, an edition that no history can give and a negative offset before anything is read', async () => {
  const { asked, tool } = reading('text');
  const { call } = await bound(tool);
  for (const refused of [
    { path: '' },
    { path: 'p'.repeat(1001) },
    { path: 'a', fromEdition: 1_000_000_000 },
    { path: 'a', fromEdition: -1 },
    { path: 'a', fromEdition: 1.5 },
    { path: 'a', version: 'v' },
    { path: 'a', offset: -1 },
    { path: 'a', offset: 0.5 },
  ]) {
    assert.notEqual((await call(refused)).kind, 'ok');
  }
  assert.deepEqual(asked, []);
});
