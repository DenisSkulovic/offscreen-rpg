// Specification: which Library a call reads, which version of a document, what a search match shows
// and where a version is placed (SP-55, SP-56, SP-96, SP-147).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  allowRead,
  chooseLibrary,
  chooseVersion,
  cutExcerpt,
  placeVersions,
  toPublishedChanges,
} from '../../../src/library/library.rules.js';

const scope = {
  own: { collectionId: 'own', edition: 3 },
  references: [{ collectionId: 'ref', edition: 1, alias: 'Lore' }],
};

it('SP-55 a call reads the story’s own Library unless it names a reference by id or alias', () => {
  assert.equal(chooseLibrary(scope), scope.own);
  assert.equal(chooseLibrary(scope, 'own'), scope.own);
  assert.equal(chooseLibrary(scope, 'Lore'), scope.references[0]);
  assert.equal(chooseLibrary(scope, 'ref'), scope.references[0]);
  assert.equal(chooseLibrary(scope, 'nowhere'), undefined);
});

it('SP-55 the latest version is read unless a call names one of the history', () => {
  const versions = [{ versionId: 'a' }, { versionId: 'b' }];
  assert.equal(chooseVersion(versions)?.versionId, 'b');
  assert.equal(chooseVersion(versions, 'a')?.versionId, 'a');
  assert.equal(chooseVersion(versions, 'c'), undefined);
});

it('SP-56 a match shows its line, or the first line with words, bounded', () => {
  assert.equal(cutExcerpt('\none\ntwo', 3), 'two');
  assert.equal(cutExcerpt('\none\ntwo', null), 'one');
  assert.equal(cutExcerpt('x'.repeat(300), 1).length, 200);
  assert.equal(cutExcerpt('one', 9), '');
});

it('SP-96 a version is placed at the first passage published with it, or at 0', () => {
  assert.deepEqual(
    placeVersions(
      [
        { versionId: 'a', fromEdition: 1 },
        { versionId: 'b', fromEdition: 5 },
      ],
      [
        { number: 1, edition: null },
        { number: 2, edition: 1 },
      ],
    ),
    [
      { versionId: 'a', passage: 2 },
      { versionId: 'b', passage: 0 },
    ],
  );
});

it('SP-147 a page of changes names what was added, removed and replaced, and where the rest starts', () => {
  const change = (documentId: string, before: boolean, after: boolean) => {
    const side = { versionId: 'v', path: `${documentId}.md`, title: 't' };
    return {
      documentId,
      before: before ? { ...side, digest: 'd' } : null,
      after: after ? { ...side, digest: 'e' } : null,
    };
  };
  const changes = [
    change('a', false, true),
    change('b', true, false),
    change('c', true, true),
  ];
  assert.deepEqual(
    toPublishedChanges(changes, 3).items.map((c) => c.kind),
    ['added', 'removed', 'replaced'],
  );
  const page = toPublishedChanges(changes, 2);
  assert.equal(page.items.length, 2);
  assert.equal(page.next, 'b');
});

it('SP-55 a read the caller has authorized passes Document Collections’ authorization', async () => {
  await assert.doesNotReject(allowRead());
});
