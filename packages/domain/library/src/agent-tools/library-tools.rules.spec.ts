// Specification: which Library a call reads and what a refusal tells the model (LIB-18, LIB-26).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { chooseLibrary, refuse } from './library-tools.rules.js';

const scope = {
  own: { collectionId: 'own', edition: 3 },
  references: [{ collectionId: 'ref', edition: 1, alias: 'Lore' }],
};

it('LIB-18 a call reads the own Library unless it names a reference by id or alias', () => {
  assert.equal(chooseLibrary(scope), scope.own);
  assert.equal(chooseLibrary(scope, 'own'), scope.own);
  assert.equal(chooseLibrary(scope, 'Lore'), scope.references[0]);
  assert.equal(chooseLibrary(scope, 'ref'), scope.references[0]);
  assert.equal(chooseLibrary(scope, 'nowhere'), undefined);
});

it('LIB-26 a refusal says what to do', () => {
  for (const code of [
    'not-found',
    'not_available',
    'unknown-library',
    'invalid_query',
    'invalid_cursor',
  ] as const) {
    assert.throws(
      () => refuse(code),
      (error) => {
        const detail: unknown =
          typeof error === 'object' && error !== null
            ? Reflect.get(error, 'detail')
            : undefined;
        return typeof detail === 'string' && detail.length > 20;
      },
      code,
    );
  }
});
