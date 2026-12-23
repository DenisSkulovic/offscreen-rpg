// Specification: `library_history` (SP-54, SP-55).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { LibraryHistoryTool } from './library-history.tool.js';
import { bound, toolScope } from '../../test/fixtures/bound-tool.js';

it('SP-54 SP-55 SP-232 reads the versions of the named document for this turn’s scope, and refuses a path or a Library name past its bound', async () => {
  const asked: unknown[] = [];
  const versions = [{ version: 'v1', fromEdition: 1, path: 'a', title: 'a' }];
  const { binding, call } = await bound(
    new LibraryHistoryTool({
      readVersions: (scope, input) => {
        asked.push([scope, input]);
        return Promise.resolve({ versions });
      },
    }),
  );
  assert.equal(binding.name, 'library_history');
  assert.equal(binding.kind, 'read');
  // SP-232: every argument at its own bound, in the characters that take the most bytes in JSON.
  const inputs = [
    { path: '\u0001'.repeat(1000), library: '\u0001'.repeat(200) },
    { path: 'a' },
  ];
  for (const input of inputs) {
    assert.deepEqual(await call(input), { kind: 'ok', output: { versions } });
  }
  for (const refused of [
    { path: '' },
    { path: 'p'.repeat(1001) },
    { path: 'a', library: 'l'.repeat(201) },
    { path: 'a', storyId: 'other' },
  ]) {
    assert.notEqual((await call(refused)).kind, 'ok');
  }
  assert.deepEqual(
    asked,
    inputs.map((input) => [toolScope, input]),
  );
});
