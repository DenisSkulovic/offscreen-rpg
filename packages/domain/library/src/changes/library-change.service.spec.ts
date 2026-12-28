// Specification: what a check and a commit ask of the current edition of a Library, what they
// answer and what they refuse (LIB-30 to LIB-32, LIB-37, LIB-39 to LIB-41). Every dependency is a
// stub.
import { expect, test } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { EditionRef } from '@offscreen/document-collections';
import { LibraryChangeService } from './library-change.service.js';
import type { LibraryManaged } from './library-change.types.js';

const ID = '00000000-0000-4000-8000-000000000001';

const library = {
  libraryId: ID,
  manager: { scopeId: 'scope', actorId: ID },
};

const kept = {
  documentId: '00000000-0000-4000-8000-0000000000d1',
  versionId: '00000000-0000-4000-8000-0000000000d2',
  digest: 'digest',
};

interface Case {
  readonly gone?: boolean;
  readonly commit?: Awaited<ReturnType<LibraryManaged['commitEdition']>>;
}

function setup(given: Case = {}) {
  const asked: unknown[] = [];
  const committed: unknown[] = [];
  const { db } = scriptedDatabase();
  const service = new LibraryChangeService(
    {
      listLive: (_tx: Tx, ref: EditionRef) => {
        asked.push(['listLive', ref]);
        return Promise.resolve(new Map([['kept.md', kept]]));
      },
    },
    {
      readCurrentEdition: (_tx, manager, collectionId) => {
        asked.push(['readCurrentEdition', manager, collectionId]);
        return Promise.resolve(
          given.gone
            ? { kind: 'not_available' as const }
            : {
                kind: 'ok' as const,
                edition: 3,
                title: 'Library',
                createdAt: '2026-01-01T00:00:00.000Z',
              },
        );
      },
      commitEdition: (_tx, manager, prepared) => {
        committed.push([
          manager,
          prepared.baseEdition,
          prepared.batch.changes.length,
        ]);
        return Promise.resolve(
          given.commit ?? { kind: 'no_op', replayed: false },
        );
      },
    },
  );
  const check = (path: string) =>
    db.transaction((tx) =>
      service.check(tx, library, {
        operationId: ID,
        changes: { publish: [{ path, text: 'Fog.' }], remove: [] },
        expected: [],
      }),
    );
  const commit = (path: string) =>
    db.transaction((tx) =>
      service.commit(tx, library, {
        operationId: ID,
        changes: { publish: [{ path, text: 'Fog.' }], remove: [] },
      }),
    );
  const commitNothing = () =>
    db.transaction((tx) =>
      service.commit(tx, library, {
        operationId: ID,
        changes: { publish: [], remove: [] },
      }),
    );
  return { check, commit, commitNothing, asked, committed };
}

test('LIB-30 LIB-32 a check answers the current edition, its documents and the problems', async () => {
  const { check, asked, committed } = setup();

  const judged = await check('../outside.md');

  expect(asked).toStrictEqual([
    ['readCurrentEdition', library.manager, ID],
    ['listLive', { collectionId: ID, edition: 3 }],
  ]);
  expect(judged).toStrictEqual({
    ref: { collectionId: ID, edition: 3 },
    live: new Map([['kept.md', kept]]),
    problems: [
      {
        code: 'invalid_path',
        field: 'publish',
        index: 0,
        path: '../outside.md',
        violation: 'dot_segment',
      },
    ],
    editionProblems: [],
  });
  expect(committed).toStrictEqual([]);
});

test('LIB-37 the changes are committed as one edition on the current one, which is answered', async () => {
  const { commit, committed } = setup({
    commit: {
      kind: 'committed',
      edition: 4,
      changed: [],
      removed: [],
      replayed: false,
    },
  });

  const edition = await commit('open.md');

  expect(edition).toBe(4);
  expect(committed).toStrictEqual([[library.manager, 3, 1]]);
});

test('LIB-39 changes that leave every document as it was answer the current edition', async () => {
  const { commit } = setup({ commit: { kind: 'no_op', replayed: false } });

  const edition = await commit('open.md');

  expect(edition).toBe(3);
});

test('LIB-41 a commit with nothing to publish or remove still asks for an edition', async () => {
  const { commitNothing, committed } = setup({
    commit: {
      kind: 'committed',
      edition: 4,
      changed: [],
      removed: [],
      replayed: false,
    },
  });

  const edition = await commitNothing();

  expect(edition).toBe(4);
  expect(committed).toStrictEqual([[library.manager, 3, 0]]);
});

test('LIB-31 a check and a commit of a Library without an edition for the manager fail', async () => {
  const { check, commit, committed } = setup({ gone: true });

  const checked = check('open.md');
  const saved = commit('open.md');

  await expect(checked).rejects.toThrow('the story Library edition is missing');
  await expect(saved).rejects.toThrow('the story Library edition is missing');
  expect(committed).toStrictEqual([]);
});

test('LIB-40 an edition that was not committed is an error', async () => {
  const { commit } = setup({
    commit: { kind: 'conflict', reason: 'base_edition' },
  });

  const refused = commit('open.md');

  await expect(refused).rejects.toThrow(
    'Library edition not committed: conflict',
  );
});

test('LIB-40 changes that Document Collections refuses commit no edition', async () => {
  const { commit, committed } = setup();

  const refused = commit('../outside.md');

  await expect(refused).rejects.toThrow(/^Library edition refused: /);
  expect(committed).toStrictEqual([]);
});

test.todo('LIB-52 a replacement leaves only the documents it publishes');
test.todo(
  'LIB-53 a replacement is checked and saved by the rules of other changes, and revises what is at its path',
);
test.todo(
  'LIB-54 a replacement with an earlier path, a path to remove or no document is a problem, and its commit fails',
);
