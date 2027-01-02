import type { ExpectedStatement } from '@offscreen/db/testing';
import { calculateDigest } from '@offscreen/text-versioning';
import {
  editionCheck,
  indexedEdition,
  indexedTexts,
  ranking,
  searchDeadline,
} from './statements.js';

const MiB = 1024 * 1024;

export const scope = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};

const LIVE = { statement: 'FROM collection_document_version' };
const IN_SCOPE = [scope.collectionId, scope.edition + 1, scope.edition];

interface StoredDocument {
  readonly n: number;
  readonly path: string;
  readonly text: string;
  /** The stored size, when a case needs another than the text's. */
  readonly bytes?: number;
}

/** What the server holds and answers for an edition whose text is not indexed. */
interface GivenDocuments {
  readonly documents: readonly StoredDocument[];
  /** The score of each document by number; left out when the search ends before it ranks. */
  readonly scores?: Readonly<Record<string, number>>;
  readonly whileSelecting?: () => void;
  readonly whileDecoding?: () => void;
}

/** Four documents, of which the last is over the 64 MiB that one search ranks. */
export const PEPPERS: readonly StoredDocument[] = [
  { n: 1, path: 'a', text: 'intro\nthe pepper ripens' },
  { n: 2, path: 'b', text: 'pepper first' },
  { n: 3, path: 'c', text: 'one\ntwo\npepper' },
  { n: 4, path: 'd', text: 'pepper beyond the bound', bytes: 65 * MiB },
];

export const PEPPER_SCORES = { 1: 0.5, 2: 0.5, 3: 0.9 };

/** One hit of an indexed search, whose match is on line 5. */
export function makeHit(changes: object = {}): Record<string, unknown> {
  return {
    document_id: docId(1),
    version_id: docId(1),
    path: 'p1',
    score: '0.1',
    chunk_text: 'a pepper',
    lines_before: '4',
    verified: true,
    ...changes,
  };
}

/** A search for `pepper` in an indexed edition, fetching one hit beyond the limit. */
export function indexedSearch(
  hits: readonly Record<string, unknown>[],
  limit: number,
): ExpectedStatement[] {
  return [
    editionCheck(scope),
    indexedEdition(scope, true),
    searchDeadline,
    {
      statement: "to_tsquery('simple'",
      values: [
        "'pepper':*",
        ["'pepper':*"],
        scope.collectionId,
        4,
        3,
        limit + 1,
        scope.collectionId,
        scope.collectionId,
      ],
      answer: hits,
    },
  ];
}

/** A metadata search for `x` whose own statement gives `answer`. */
export function metadataSearch(
  answer: ExpectedStatement['answer'] = [],
): ExpectedStatement[] {
  return [
    editionCheck(scope),
    searchDeadline,
    { ...LIVE, values: [...IN_SCOPE, '%x%', 6], answer },
  ];
}

/** A search for `pepper` in an edition whose text is not indexed. */
export function unindexedSearch({
  documents,
  scores,
  whileSelecting,
  whileDecoding,
}: GivenDocuments): ExpectedStatement[] {
  const readable = documents.filter(({ bytes = 0 }) => bytes < 64 * MiB);
  return [
    editionCheck(scope),
    indexedEdition(scope, false),
    searchDeadline,
    {
      ...LIVE,
      values: [...IN_SCOPE, 501],
      answer: () => {
        whileSelecting?.();
        return documents.map(({ n, path, text, bytes }) => ({
          document_id: docId(n),
          version_id: docId(n),
          path,
          text_id: `text-${String(n)}`,
          byte_length: bytes ?? text.length,
        }));
      },
    },
    {
      ...indexedTexts(
        scope.collectionId,
        readable.map(({ n }) => `text-${String(n)}`),
        [],
      ),
      answer: () => {
        whileDecoding?.();
        return readable.map(({ n, text }) => ({
          text_id: `text-${String(n)}`,
          digest: calculateDigest(text),
          text,
        }));
      },
    },
    ...(scores === undefined
      ? []
      : [
          ranking(
            'pepper',
            Object.entries(scores).map(([n, score]) => ({
              id: docId(Number(n)),
              score: String(score),
              best_chunk: 0,
            })),
          ),
        ]),
  ];
}

function docId(n: number): string {
  return `00000000-0000-4000-8000-00000000000${String(n)}`;
}
