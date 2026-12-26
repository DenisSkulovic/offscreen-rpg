import { expect, test } from 'vitest';
import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import {
  bodyReads,
  COLLECTION,
  DOCUMENT,
  historyRows,
  makeRow,
  makeSummary,
  makeVersion,
  ref,
} from '../../../test/fixtures/document-rows.js';
import {
  editionCheck,
  liveDocuments,
  membership,
} from '../../../test/fixtures/statements.js';
import { makeTextService } from '../../../test/fixtures/text-service.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { MemberReadingService } from './member-reading.service.js';
import { encodePathCursor } from './path-cursor.rules.js';
import { ReadAccessRepository } from './read-access.repository.js';

const actor = { userId: 'u-1' };
const active = { mode: 'ordinary', retiredAt: null };
const retired = { mode: 'ordinary', retiredAt: '2026-01-01T00:00:00Z' };
const LIMIT = 32_768;

type Read = (service: MemberReadingService, db: Db) => Promise<unknown>;

const READS: readonly { read: string; run: Read }[] = [
  {
    read: 'the current edition',
    run: (service, db) => service.readCurrentEdition(db, actor, COLLECTION),
  },
  {
    read: 'a history',
    run: (service, db) =>
      service.listDocumentHistory(db, actor, {
        collectionId: COLLECTION,
        documentId: DOCUMENT,
      }),
  },
  {
    read: 'a list',
    run: (service, db) => service.listDocuments(db, actor, { ref }),
  },
  {
    read: 'a document',
    run: (service, db) =>
      service.readDocument(db, actor, { ref, documentId: DOCUMENT }),
  },
  {
    read: 'a preview of a list',
    run: (service, db) => service.previewDocuments(db, actor, { ref }),
  },
  {
    read: 'a preview of a document',
    run: (service, db) =>
      service.previewDocument(db, actor, { ref, documentId: DOCUMENT }),
  },
];

const REFUSED = [
  { by: 'a stranger', root: undefined, role: undefined },
  {
    by: 'a reader of a managed collection',
    root: { mode: 'managed', retiredAt: null },
    role: undefined,
  },
  { by: 'an account without a role', root: active, role: undefined },
  { by: 'an editor of a retired collection', root: retired, role: 'editor' },
  { by: 'a reader of a retired collection', root: retired, role: 'reader' },
];

function rootRow(row: Record<string, unknown> | undefined): ExpectedStatement {
  return {
    statement: 'from "document_collection"',
    values: [COLLECTION],
    answer: row === undefined ? [] : [row],
  };
}

/** The member row, held by a share lock until the read commits. */
function memberRow(role: string | undefined): ExpectedStatement {
  return {
    ...membership(COLLECTION, 'u-1', role),
    statement: /from "collection_grant" .* for share$/,
  };
}

const admitted = [rootRow(active), memberRow('reader')];

function setup(statements: readonly ExpectedStatement[] = []) {
  const versions = new DocumentVersionRepository();
  const memberReadingService = new MemberReadingService(
    new ReadAccessRepository(),
    new EditionRepository(),
    versions,
    makeTextService(),
  );
  const { db, statements: asked } = scriptedDatabase(statements);
  return { memberReadingService, db, asked };
}

test.each(REFUSED.flatMap((who) => READS.map((what) => ({ ...who, ...what }))))(
  'DC-46 DC-73 DC-104 DC-122 DC-143 DC-144 $read asked for by $by is not available, and nothing more is read',
  async ({ root, role, run }) => {
    const member = root?.mode === 'ordinary' ? [memberRow(role)] : [];
    const { memberReadingService, db } = setup([rootRow(root), ...member]);

    expect(await run(memberReadingService, db)).toStrictEqual({
      kind: 'not_available',
    });
  },
);

test.each([
  { name: 'a reader of an active', root: active, role: 'reader' },
  { name: 'an owner of a retired', root: retired, role: 'owner' },
])(
  'DC-9 DC-29 DC-74 $name collection reads its current edition while the member row is locked',
  async ({ root, role }) => {
    const head = { edition: 4, title: 'Lore', createdAt: 'then' };
    const { memberReadingService, db } = setup([
      rootRow(root),
      memberRow(role),
      {
        statement: /from "collection_edition" .*order by .*desc limit/,
        values: [COLLECTION, 1],
        answer: [head],
      },
    ]);

    const current = await memberReadingService.readCurrentEdition(
      db,
      actor,
      COLLECTION,
    );

    expect(current).toStrictEqual({ kind: 'ok', ...head });
  },
);

test('DC-29 a collection without an edition is not available', async () => {
  const { memberReadingService, db } = setup([
    ...admitted,
    { statement: 'from "collection_edition"' },
  ]);

  expect(
    await memberReadingService.readCurrentEdition(db, actor, COLLECTION),
  ).toStrictEqual({
    kind: 'not_available',
  });
});

test.each(
  READS.filter(({ read }) => read === 'a list' || read === 'a document'),
)('DC-39 $read of a missing edition is not available', async ({ run }) => {
  const { memberReadingService, db } = setup([
    ...admitted,
    editionCheck(ref, false),
  ]);

  expect(await run(memberReadingService, db)).toStrictEqual({
    kind: 'not_available',
  });
});

test('DC-40 DC-47 DC-164 a list for members holds its limit, leaves the digests out and continues after its last path', async () => {
  const { memberReadingService, db } = setup([
    ...admitted,
    editionCheck(ref),
    liveDocuments(ref, [makeRow('a'), makeRow('b'), makeRow('c')], 3),
  ]);

  const page = await memberReadingService.listDocuments(db, actor, {
    ref,
    limit: 2,
  });

  expect(page).toStrictEqual({
    kind: 'ok',
    documents: [makeSummary('a'), makeSummary('b')],
    nextAfterPath: 'b',
  });
});

test('DC-42 DC-87 a history is given newest first, a page at a time, without the id of the document', async () => {
  const { memberReadingService, db } = setup([
    ...admitted,
    historyRows([makeVersion(3), makeVersion(2), makeVersion(1)], 3),
  ]);

  const page = await memberReadingService.listDocumentHistory(db, actor, {
    collectionId: COLLECTION,
    documentId: DOCUMENT,
    limit: 2,
  });

  const { documentId: _, ...newest } = makeVersion(3);
  expect(page).toStrictEqual({
    kind: 'ok',
    versions: [newest, { ...newest, versionId: 'v2', fromEdition: 2 }],
    nextBeforeEdition: 2,
  });
});

test('DC-42 a page of a history before an edition with no version is an empty page', async () => {
  const { memberReadingService, db } = setup([
    ...admitted,
    historyRows([], 1, 101),
  ]);

  const page = await memberReadingService.listDocumentHistory(db, actor, {
    collectionId: COLLECTION,
    documentId: DOCUMENT,
    beforeEdition: 1,
  });

  expect(page).toStrictEqual({ kind: 'ok', versions: [] });
});

test('DC-42 DC-112 the history of a document that is not in the collection is not available', async () => {
  const { memberReadingService, db } = setup([...admitted, historyRows([])]);

  expect(
    await memberReadingService.listDocumentHistory(db, actor, {
      collectionId: COLLECTION,
      documentId: DOCUMENT,
    }),
  ).toStrictEqual({
    kind: 'not_available',
  });
});

test('DC-41 DC-45 a member reads a named version of a document whole, with its ids', async () => {
  const { memberReadingService, db } = setup([
    ...admitted,
    ...bodyReads('hello', 'v-9'),
  ]);

  const document = await memberReadingService.readDocument(db, actor, {
    ref,
    documentId: DOCUMENT,
    versionId: 'v-9',
  });

  expect(document).toStrictEqual({
    kind: 'ok',
    ...makeSummary('a.md'),
    documentId: DOCUMENT,
    text: 'hello',
    utf16Length: 5,
  });
});

test('DC-87 DC-92 a preview of a long document gives one window with its ids, and where to continue', async () => {
  const { memberReadingService, db } = setup([
    ...admitted,
    ...bodyReads('a'.repeat(LIMIT + 3)),
  ]);

  const window = await memberReadingService.previewDocument(db, actor, {
    ref,
    documentId: DOCUMENT,
  });

  expect(window).toStrictEqual({
    kind: 'ok',
    ...ref,
    documentId: DOCUMENT,
    versionId: 'v-a.md',
    path: 'a.md',
    text: 'a'.repeat(LIMIT),
    start: 0,
    end: LIMIT,
    nextStart: LIMIT,
  });
});

test('DC-41 DC-92 a preview of a given range is exact', async () => {
  const { memberReadingService, db } = setup([
    ...admitted,
    ...bodyReads('hello'),
  ]);

  const window = await memberReadingService.previewDocument(db, actor, {
    ref,
    documentId: DOCUMENT,
    start: 1,
    end: 3,
  });

  expect(window).toMatchObject({ kind: 'ok', text: 'el' });
});

test('DC-41 DC-92 a preview of a range that ends after the text is invalid', async () => {
  const { memberReadingService, db } = setup([
    ...admitted,
    ...bodyReads('hello'),
  ]);

  const window = await memberReadingService.previewDocument(db, actor, {
    ref,
    documentId: DOCUMENT,
    start: 0,
    end: 6,
  });

  expect(window).toStrictEqual({ kind: 'invalid_range' });
});

test('DC-40 a preview of a list carries a continuation bound to its collection and edition', async () => {
  const { memberReadingService, db } = setup([
    ...admitted,
    editionCheck(ref),
    liveDocuments(ref, [makeRow('a'), makeRow('b')], 2),
  ]);

  const page = await memberReadingService.previewDocuments(db, actor, {
    ref,
    limit: 1,
  });

  expect(page).toStrictEqual({
    kind: 'ok',
    ...ref,
    items: [makeSummary('a')],
    nextCursor: encodePathCursor([COLLECTION, 2], 'a'),
  });
});

test('DC-40 the preview after a continuation begins after its path', async () => {
  const { memberReadingService, db } = setup([
    ...admitted,
    editionCheck(ref),
    liveDocuments(ref, [makeRow('b')], 'a', 2),
  ]);

  const page = await memberReadingService.previewDocuments(db, actor, {
    ref,
    cursor: encodePathCursor([COLLECTION, 2], 'a'),
    limit: 1,
  });

  expect(page).toStrictEqual({ kind: 'ok', ...ref, items: [makeSummary('b')] });
});

test.each([
  { name: 'that is unreadable', cursor: '!' },
  {
    name: 'of another edition',
    cursor: encodePathCursor([COLLECTION, 3], 'a'),
  },
])(
  'DC-40 DC-53 DC-144 a continuation $name is refused before anything is read',
  async ({ cursor }) => {
    const { memberReadingService, db, asked } = setup();

    const page = await memberReadingService.previewDocuments(db, actor, {
      ref,
      cursor,
    });

    expect(page).toStrictEqual({ kind: 'invalid_cursor' });
    expect(asked).toStrictEqual([]);
  },
);

// (not built)
test.todo(
  'DC-11 any reader reads the current edition of a public collection, no other edition, and never edits',
);
