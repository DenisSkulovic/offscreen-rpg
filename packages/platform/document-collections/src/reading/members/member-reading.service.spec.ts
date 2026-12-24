import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedDatabase,
  type ExpectedStatement,
  type ScriptedDatabase,
} from '@offscreen/db/testing';
import { calculateDigest } from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  editionCheck,
  indexedTexts,
  liveDocuments,
  membership,
} from '../../../test/fixtures/statements.js';
import { DocumentTextService } from '../../texts/document-text.service.js';
import { SearchTextRepository } from '../../texts/search-text.repository.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { MemberReadingService } from './member-reading.service.js';
import { decodePathCursor, encodePathCursor } from './path-cursor.rules.js';
import { ReadAccessRepository } from './read-access.repository.js';

const versions = new DocumentVersionRepository();
const members = new MemberReadingService(
  new ReadAccessRepository(),
  new EditionRepository(),
  versions,
  new DocumentTextService(
    new SearchTextRepository(),
    versions,
    createTextStore(),
  ),
);

const ref = {
  collectionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
  edition: 2,
};
const { collectionId } = ref;
const actor = { userId: 'u-1' };
const DOC = '00000000-0000-4000-8000-000000000001';

const root = (rows: Record<string, unknown>[]): ExpectedStatement => ({
  statement: 'from "document_collection"',
  values: [collectionId],
  answer: rows,
});
const active = { mode: 'ordinary', retiredAt: null };
/** The member row, held by a share lock until the read commits. */
const memberRow = (role: string | undefined): ExpectedStatement => ({
  ...membership(collectionId, 'u-1', role),
  statement: /from "collection_grant" .* for share$/,
});
const admitted = [root([active]), memberRow('reader')];

const summary = (path: string) => ({
  documentId: path,
  versionId: `v-${path}`,
  path,
  title: path,
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 1,
});
const listed = (path: string) => ({
  ...summary(path),
  digest: calculateDigest(path),
});

/** Every operation a member may run, each against a database that answers `reads`. */
const operations = [
  (fake: ScriptedDatabase) =>
    members.getCurrentEdition(fake.db, actor, collectionId),
  (fake: ScriptedDatabase) =>
    members.listDocumentHistory(fake.db, actor, {
      collectionId,
      documentId: DOC,
    }),
  (fake: ScriptedDatabase) => members.listDocuments(fake.db, actor, { ref }),
  (fake: ScriptedDatabase) =>
    members.readDocument(fake.db, actor, { ref, documentId: DOC }),
  (fake: ScriptedDatabase) => members.previewDocuments(fake.db, actor, { ref }),
  (fake: ScriptedDatabase) =>
    members.previewDocument(fake.db, actor, { ref, documentId: DOC }),
];

test('DC-46 DC-73 a missing or managed collection, a non-member and a non-owner of a retired one read nothing more', async () => {
  for (const reads of [
    [root([])],
    [root([{ mode: 'managed', retiredAt: null }])],
    [root([active]), memberRow(undefined)],
    [root([{ mode: 'ordinary', retiredAt: 'then' }]), memberRow('editor')],
    [root([{ mode: 'ordinary', retiredAt: 'then' }]), memberRow('reader')],
  ]) {
    for (const run of operations) {
      assert.deepEqual(await run(scriptedDatabase(reads)), {
        kind: 'not-available',
      });
    }
  }
});

test('DC-9 DC-29 DC-74 a member reads the current edition under the member share lock; an owner also when retired', async () => {
  const head = { edition: 4, title: 'Lore', createdAt: 'then' };
  for (const [rootRow, role] of [
    [active, 'reader'],
    [{ mode: 'ordinary', retiredAt: 'then' }, 'owner'],
  ] as const) {
    const fake = scriptedDatabase([
      root([rootRow]),
      memberRow(role),
      {
        statement: /from "collection_edition" .*order by .*desc limit/,
        values: [collectionId, 1],
        answer: [head],
      },
    ]);
    assert.deepEqual(
      await members.getCurrentEdition(fake.db, actor, collectionId),
      { kind: 'ok', ...head },
    );
  }
});

test('DC-29 a collection with no edition row is not available', async () => {
  const fake = scriptedDatabase([
    ...admitted,
    { statement: 'from "collection_edition"' },
  ]);
  assert.deepEqual(
    await members.getCurrentEdition(fake.db, actor, collectionId),
    { kind: 'not-available' },
  );
});

test('DC-39 a missing edition is not available for listing and reading', async () => {
  for (const run of [operations[2], operations[3]]) {
    assert.ok(run !== undefined);
    assert.deepEqual(
      await run(scriptedDatabase([...admitted, editionCheck(ref, false)])),
      { kind: 'not-available' },
    );
  }
});

test('DC-40 DC-47 the listing for members leaves digests out, holds the limit and continues after the last path', async () => {
  const fake = scriptedDatabase([
    ...admitted,
    editionCheck(ref),
    liveDocuments(ref, [listed('a'), listed('b'), listed('c')], 3),
  ]);
  assert.deepEqual(
    await members.listDocuments(fake.db, actor, { ref, limit: 2 }),
    {
      kind: 'ok',
      documents: [summary('a'), summary('b')],
      nextAfterPath: 'b',
    },
  );
});

test('DC-87 a documents page holds at most 100 items', async () => {
  for (const [limit, fetch] of [
    [undefined, 101],
    [500, 101],
    [0, 2],
  ] as const) {
    const fake = scriptedDatabase([
      ...admitted,
      editionCheck(ref),
      liveDocuments(ref, [], fetch),
    ]);
    await members.listDocuments(fake.db, actor, { ref, limit });
  }
});

const version = (fromEdition: number) => ({
  documentId: DOC,
  versionId: `v${String(fromEdition)}`,
  fromEdition,
  toEdition: null,
  path: 'p',
  title: 't',
});
const historyRead = (
  rows: Record<string, unknown>[],
  ...values: unknown[]
): ExpectedStatement => ({
  statement: /from "collection_document_version" .*"from_edition" desc/,
  values: [collectionId, DOC, ...values],
  answer: rows,
});
const history = (
  reads: ExpectedStatement[],
  input: { beforeEdition?: number; limit?: number } = {},
) =>
  members.listDocumentHistory(
    scriptedDatabase([...admitted, ...reads]).db,
    actor,
    { collectionId, documentId: DOC, ...input },
  );

test('DC-42 DC-87 history lists newest first a page at a time, without the document id, and continues', async () => {
  const page = await history(
    [historyRead([version(3), version(2), version(1)], 3)],
    { limit: 2 },
  );
  assert.ok(page.kind === 'ok');
  assert.deepEqual(
    page.versions.map((v) => v.fromEdition),
    [3, 2],
  );
  assert.equal('documentId' in (page.versions[0] ?? {}), false);
  assert.equal(page.nextBeforeEdition, 2);
  const last = await history([historyRead([version(1)], 2, 101)], {
    beforeEdition: 2,
  });
  assert.ok(last.kind === 'ok');
  assert.equal(last.nextBeforeEdition, undefined);
});

test('DC-42 a document with no version is not available; a later empty page is an empty page', async () => {
  assert.deepEqual(await history([historyRead([])]), {
    kind: 'not-available',
  });
  assert.deepEqual(await history([historyRead([])], { beforeEdition: 1 }), {
    kind: 'ok',
    versions: [],
  });
});

const live = { ...summary('notes/a.md'), documentId: DOC, textId: 'text-1' };
const bodyReads = (text: string, ...asked: unknown[]): ExpectedStatement[] => [
  ...admitted,
  editionCheck(ref),
  liveDocuments(ref, [live], DOC, ...asked),
  indexedTexts(
    collectionId,
    ['text-1'],
    [{ text_id: 'text-1', digest: calculateDigest(text), text }],
  ),
];

test('DC-41 DC-45 a member reads a document whole, with its ids', async () => {
  const fake = scriptedDatabase(bodyReads('hello', 'v-9'));
  const read = await members.readDocument(fake.db, actor, {
    ref,
    documentId: DOC,
    versionId: 'v-9',
  });
  assert.ok(read.kind === 'ok');
  assert.equal(read.text, 'hello');
  assert.equal(read.documentId, DOC);
  assert.equal(read.versionId, 'v-notes/a.md');
  assert.equal(read.utf16Length, 5);
});

test('DC-87 DC-92 a preview read returns one window with its ids and path', async () => {
  const text = 'a'.repeat(32 * 1024 + 3);
  const fake = scriptedDatabase(bodyReads(text));
  const window = await members.previewDocument(fake.db, actor, {
    ref,
    documentId: DOC,
  });
  assert.ok(window.kind === 'ok');
  assert.equal(window.text.length, 32 * 1024);
  assert.equal(window.nextStart, 32 * 1024);
  assert.equal(window.path, 'notes/a.md');
  assert.equal(window.documentId, DOC);
  assert.equal(window.versionId, 'v-notes/a.md');
  assert.equal(window.edition, 2);
});

test('DC-41 DC-92 a preview range out of bounds is invalid-range; a given one is exact', async () => {
  const preview = (start: number, end: number) =>
    members.previewDocument(scriptedDatabase(bodyReads('hello')).db, actor, {
      ref,
      documentId: DOC,
      start,
      end,
    });
  assert.deepEqual(await preview(0, 6), { kind: 'invalid-range' });
  const exact = await preview(1, 3);
  assert.ok(exact.kind === 'ok');
  assert.equal(exact.text, 'el');
});

test('DC-40 a preview page carries an opaque continuation bound to its collection and edition', async () => {
  const view = [collectionId, 2];
  const fake = scriptedDatabase([
    ...admitted,
    editionCheck(ref),
    liveDocuments(ref, [listed('a'), listed('b')], 2),
  ]);
  const page = await members.previewDocuments(fake.db, actor, {
    ref,
    limit: 1,
  });
  assert.ok(page.kind === 'ok' && page.nextCursor !== undefined);
  assert.deepEqual(page.items, [summary('a')]);
  assert.equal(page.collectionId, collectionId);
  assert.equal(page.edition, 2);
  assert.equal(decodePathCursor(view, page.nextCursor), 'a');
  const next = scriptedDatabase([
    ...admitted,
    editionCheck(ref),
    liveDocuments(ref, [listed('b')], 'a', 2),
  ]);
  const last = await members.previewDocuments(next.db, actor, {
    ref,
    cursor: page.nextCursor,
    limit: 1,
  });
  assert.ok(last.kind === 'ok');
  assert.equal(last.nextCursor, undefined);
});

test('DC-40 an invalid or foreign preview continuation is invalid-cursor before any read', async () => {
  for (const cursor of ['!', encodePathCursor([collectionId, 3], 'a')]) {
    const fake = scriptedDatabase();
    assert.deepEqual(
      await members.previewDocuments(fake.db, actor, { ref, cursor }),
      { kind: 'invalid-cursor' },
    );
    assert.deepEqual(fake.statements, []);
  }
});

// (not built)
test.todo(
  'DC-11 any reader reads the current edition of a public collection, no other edition, and never edits',
);
