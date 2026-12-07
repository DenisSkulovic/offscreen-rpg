import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  entryOf,
  readArchive,
  readArchiveDocument,
} from '../../src/archive/read.js';
import type { Db } from '@offscreen/document-collections';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (over: Record<string, unknown>) =>
  ({
    id: id(1),
    storyId: id(2),
    sequence: 1,
    admissionId: id(3),
    attemptId: null,
    kind: 'foundation',
    provenance: 'authored',
    passageOrdinal: null,
    priorPublicationId: null,
    collectionEdition: 4,
    passageDocumentId: null,
    passageVersionId: null,
    offeredIntentions: null,
    effectiveConfigurationRevision: 1,
    preparedReleaseKey: 'k',
    preparedReleaseVersion: 'v',
    preparedReleaseDigest: 'd',
    createdAt: '',
    ...over,
  }) as Parameters<typeof entryOf>[0];

test('entry: foundation is labelled by kind with no passage; a passage carries ordinal and provenance', () => {
  const foundation = entryOf(row({}), null);
  assert.equal(foundation.kind, 'foundation');
  assert.equal(foundation.passageOrdinal, null);
  assert.equal(foundation.passage, null);
  const passage = entryOf(
    row({
      kind: 'passage',
      provenance: 'generated',
      passageOrdinal: 2,
      offeredIntentions: [{ id: 'a' }],
    }),
    { documentId: id(5), versionId: id(6), text: 'x' },
  );
  assert.equal(passage.provenance, 'generated');
  assert.equal(passage.passageOrdinal, 2);
  assert.deepEqual(passage.offeredIntentions, [{ id: 'a' }]);
  // Only publication facts and the exact passage body: no draft, scratch or working field.
  assert.deepEqual(Object.keys(passage).sort(), [
    'collectionEdition',
    'kind',
    'offeredIntentions',
    'passage',
    'passageOrdinal',
    'provenance',
    'publicationId',
    'sequence',
  ]);
});

// Input is refused before any transaction opens (the db is never touched).
const untouched = new Proxy(
  {},
  {
    get() {
      throw new Error('db touched');
    },
  },
) as unknown as Db;
const actor = { userId: 'u' };

test('no latest fallback and no spoiler parameter: a version is required and unknown keys are refused', async () => {
  await assert.rejects(
    readArchiveDocument(untouched, actor, {
      storyId: id(1),
      publicationId: id(2),
      documentId: id(3),
    } as never),
  );
  await assert.rejects(
    readArchiveDocument(untouched, actor, {
      storyId: id(1),
      publicationId: id(2),
      documentId: id(3),
      versionId: id(4),
      showSpoilers: true,
    } as never),
  );
  await assert.rejects(
    readArchive(untouched, actor, { storyId: id(1), limit: 21 }),
  );
});

test('source: every read authorizes read capability before any row read; no working state is touched', () => {
  const src = readFileSync('src/archive/read.ts', 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  assert.match(code, /capability: 'read'/);
  assert.doesNotMatch(code, /capability: 'play'/);
  // Each transaction body opens with the member check.
  const bodies = code.split('db.transaction(async (tx) => {').slice(1);
  assert.equal(bodies.length, 4);
  for (const body of bodies)
    assert.match(body.trimStart(), /^await authorizeRead\(tx,/);
  // Published relations only; never the working, scratch, draft or receipt tables.
  assert.doesNotMatch(
    code,
    /storyPlayContent|storyRetainedDraft|storyPlayWorking|working\/|drafts\/|listDocumentHistory|readDocument\(|listDocuments\(/,
  );
  assert.match(code, /documentHistory\(db, scope/);
});

test('exports: archive reads and the verified opening, none of the publication internals', () => {
  const index = readFileSync('src/index.ts', 'utf8')
    .replace(/\/\/.*/g, '')
    .replace("export { publishPreparedOpening } from './publication/prepared-opening.js';", '');
  assert.doesNotMatch(index, /publication|publish|commit|admit/i);
  assert.match(index, /readArchive\b/);
});
