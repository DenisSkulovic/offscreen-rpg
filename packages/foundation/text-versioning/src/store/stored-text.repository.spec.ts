import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';

import { SCOPE_ID } from '../../test/fixtures/stored-texts.js';
import { StoredTextRepository } from './stored-text.repository.js';

function setup() {
  return { storedTextRepository: new StoredTextRepository() };
}

test.each([
  { found: 'an erased scope', rows: [{ erased: true }], erased: true },
  { found: 'a live scope', rows: [{ erased: false }], erased: false },
  { found: 'a scope never written', rows: [], erased: false },
])(
  'TV-34 isScopeErased of $found answers $erased',
  async ({ rows, erased }) => {
    const { storedTextRepository } = setup();
    const { db } = scriptedDatabase([
      {
        statement: 'FROM text_scope',
        values: [SCOPE_ID],
        times: 1,
        answer: rows,
      },
    ]);

    const answer = await storedTextRepository.isScopeErased(db, SCOPE_ID);

    expect(answer).toBe(erased);
  },
);
