import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { StoredTextRepository } from './stored-text.repository.js';

const scopeId = randomUUID();
const texts = new StoredTextRepository();

test('TV-34 isScopeErased reports the scope erased flag, and false for a scope never written', async () => {
  for (const [rows, expected] of [
    [[{ erased: true }], true],
    [[{ erased: false }], false],
    [[], false],
  ] as const) {
    const server = scriptedDatabase([
      {
        statement: 'from text_scope',
        values: [scopeId],
        times: 1,
        answer: rows,
      },
    ]);
    assert.equal(await texts.isScopeErased(server.db, scopeId), expected);
  }
});
