import type { ExpectedStatement } from '@offscreen/db/testing';
import { calculateDigest } from '@offscreen/text-versioning';
import { canonicalDigest } from '../../src/operations/operation-digest.rules.js';
import { prepareBatch } from '../../src/writing/editions/batch.rules.js';
import {
  liveTexts,
  membership,
  ordinaryRoot,
  receiptRead,
  storedText,
  storingTexts,
} from './statements.js';

export const alice = { userId: 'alice' };
export const COLLECTION = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
export const OPERATION = '4f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';

/** Two documents of edition 4: the one a case changes and the one it removes. */
export const NOTE = {
  documentId: '00000000-0000-4000-8000-000000000001',
  versionId: '00000000-0000-4000-8000-000000000002',
  bodyTextId: '00000000-0000-4000-8000-000000000003',
  path: 'old.md',
};
export const GONE = {
  documentId: '00000000-0000-4000-8000-000000000004',
  versionId: '00000000-0000-4000-8000-000000000005',
  bodyTextId: '00000000-0000-4000-8000-000000000006',
  path: 'gone.md',
};

/** The version that edition 5 opens for the renamed document. */
const OPENED = '00000000-0000-4000-8000-000000000007';

export const creation = {
  kind: 'create',
  path: 'new.md',
  title: 'New',
  mediaType: 'text/markdown',
  body: 'fresh words',
};

/** A new document, a renamed one and a removed one. */
export const threeChanges = [
  creation,
  makeRename(),
  {
    kind: 'remove',
    documentId: GONE.documentId,
    expectedVersionId: GONE.versionId,
  },
];

/** What the edit of the three changes answers, first and again. */
export const committed = {
  kind: 'committed',
  edition: 5,
  changed: [
    { documentId: NOTE.documentId, versionId: OPENED, path: 'moved.md' },
  ],
  removed: [GONE.documentId],
};

/** What edition 5 opened and ended, as its rows say. */
export const readBack: ExpectedStatement[] = [
  {
    statement: /from "collection_document_version" .*"from_edition" = /,
    values: [COLLECTION, 5],
    answer: [
      { documentId: NOTE.documentId, versionId: OPENED, path: 'moved.md' },
    ],
  },
  {
    statement: /from "collection_document_version" .*"to_edition" = /,
    values: [COLLECTION, 5],
    answer: [{ documentId: NOTE.documentId }, { documentId: GONE.documentId }],
  },
];

/** What admits a fresh edit: the locked root, the editor and an unused operation id. */
export const admission: ExpectedStatement[] = [
  ordinaryRoot(COLLECTION),
  membership(COLLECTION, 'alice', 'editor'),
  receiptRead(COLLECTION, OPERATION),
];

/** The rows and search text that the three changes write after the closes. */
export const opened: ExpectedStatement[] = [
  { statement: 'insert into "collection_document" ', values: [COLLECTION] },
  {
    // The renamed document keeps its stored body.
    statement: 'insert into "collection_document_version"',
    values: [COLLECTION, 5, 'new.md', 'moved.md', NOTE.bodyTextId],
  },
  {
    statement: 'SELECT text_id FROM collection_search_text',
    values: [COLLECTION],
    answer: [{ text_id: NOTE.bodyTextId }],
  },
  {
    statement: 'INSERT INTO collection_search_text',
    values: [COLLECTION, 'fresh words'],
    times: 1,
  },
  { statement: 'INSERT INTO collection_search_chunk', values: [COLLECTION] },
  {
    statement: 'DELETE FROM collection_search_text',
    values: [COLLECTION, [NOTE.bodyTextId, GONE.bodyTextId]],
  },
];

export const titleRead: ExpectedStatement = {
  statement: 'select "title" from "collection_edition"',
  values: [COLLECTION, 4],
  answer: [{ title: 'Notes' }],
};

export function makeRename(changes: object = {}): Record<string, unknown> {
  return {
    kind: 'rename',
    documentId: NOTE.documentId,
    expectedVersionId: NOTE.versionId,
    path: 'moved.md',
    ...changes,
  };
}

/** The head edition and the documents live at it. */
export function headReads(
  edition: number,
  live: readonly (typeof NOTE)[],
): ExpectedStatement[] {
  return [
    headRead(edition),
    {
      statement: /"to_edition" is null/,
      values: [COLLECTION],
      times: 1,
      answer: live.map(({ documentId, versionId, bodyTextId, path }) => ({
        documentId,
        path,
        title: path,
        mediaType: 'text/markdown',
        labels: [],
        bodyTextId,
        bodyDigest: 'unchanged',
        versionId,
      })),
    },
  ];
}

export function headRead(edition: number): ExpectedStatement {
  return {
    statement: 'select max("edition") from "collection_edition"',
    values: [COLLECTION],
    answer: [{ edition }],
  };
}

/** The record that an edit leaves of itself. */
export function editRecord(...values: readonly unknown[]): ExpectedStatement {
  return {
    statement: 'insert into "collection_operation"',
    values: [OPERATION, 'edit-batch', ...values],
  };
}

/** The edit of the three changes up to its closes, which end the versions in `closed`. */
export function threeChangesUpTo(
  closed: readonly string[],
): ExpectedStatement[] {
  return [
    ...admission,
    ...headReads(4, [NOTE, GONE]),
    titleRead,
    liveTexts(COLLECTION, [calculateDigest('fresh words')], []),
    ...storingTexts(COLLECTION),
    storedText(COLLECTION),
    editRecord('edition-created', 5),
    {
      statement: 'insert into "collection_edition"',
      values: [COLLECTION, 5, 'Notes'],
    },
    {
      statement: 'update "collection_document_version"',
      values: [5, COLLECTION, NOTE.versionId, GONE.versionId],
      answer: closed.map((versionId) => ({ versionId })),
    },
  ];
}

/** A version that no document has. */
export const UNKNOWN = '00000000-0000-4000-8000-000000000009';

export function makeBatch(changes: object = {}): Record<string, unknown> {
  return {
    collectionId: COLLECTION,
    operationId: OPERATION,
    changes: [makeRename()],
    ...changes,
  };
}

/** The digest under which Alice's batch is recorded. */
export function digestOf(batch: Record<string, unknown>): string {
  const prepared = prepareBatch(batch);
  if (prepared.kind !== 'ok') {
    throw new Error('The batch of the case is not valid');
  }
  return canonicalDigest('edit-batch', alice, prepared.batch.digestInput);
}
