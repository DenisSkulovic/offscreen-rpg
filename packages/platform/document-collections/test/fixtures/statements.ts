import type {
  ExpectedStatement,
  ScriptedAnswer,
  ScriptedDatabase,
} from '@offscreen/db/testing';

/** The package's own statements, scripted by name with the parameters each must carry. */

type Rows = readonly Record<string, unknown>[];

interface Ref {
  readonly collectionId: string;
  readonly edition: number;
}

/** The check that an exact edition exists. */
export const editionCheck = (
  { collectionId, edition }: Ref,
  exists = true,
): ExpectedStatement => ({
  statement: /^select "edition" from "collection_edition" where/,
  values: [collectionId, edition],
  answer: exists ? [{ edition }] : [],
});

/** The documents live at an edition; `asked` is what else the read filters by. */
export const liveDocuments = (
  { collectionId, edition }: Ref,
  rows: Rows,
  ...asked: unknown[]
): ExpectedStatement => ({
  statement: 'from "collection_document_version"',
  values: [collectionId, edition + 1, edition, ...asked],
  answer: rows,
});

/** The bodies a collection has indexed, of the texts asked for. */
export const indexedTexts = (
  collectionId: string,
  textIds: readonly string[],
  rows: Rows,
): ExpectedStatement => ({
  statement: 'from collection_search_text s',
  values: [collectionId, textIds],
  answer: rows,
});

/** The stored chain of each text asked for. */
export const storedChains = (
  collectionId: string,
  textIds: readonly string[],
  rows: Rows,
): ExpectedStatement => ({
  statement: 'with recursive',
  values: [collectionId, textIds],
  answer: rows,
});

/** A collection's own row, as an edit locks it. */
export const lockedRoot = (
  collectionId: string,
  rows: Rows,
): ExpectedStatement => ({
  statement: /from "document_collection" .* for update$/,
  values: [collectionId],
  answer: rows,
});

export const membership = (
  collectionId: string,
  userId: string,
  role: string | undefined,
): ExpectedStatement => ({
  statement: /^select .*from "collection_grant"/,
  values: [collectionId, userId],
  answer: role === undefined ? [] : [{ role }],
});

/** Whether an edition is indexed for search. */
export const indexedEdition = (
  { collectionId, edition }: Ref,
  indexed: boolean,
): ExpectedStatement => ({
  statement: 'from "collection_indexed_edition"',
  values: [collectionId, edition],
  answer: [{ indexed }],
});

/** The statement deadline a search sets before each query. */
export const searchDeadline: ExpectedStatement = {
  statement: "set_config('statement_timeout'",
};

/** The ranking of on-demand bodies. */
export const ranking = (
  term: string,
  answer: ScriptedAnswer,
): ExpectedStatement => ({
  statement: 'jsonb_to_recordset',
  values: [term],
  answer,
});

/** The transactions that began, as the BEGIN statements the driver received. */
export const beginsOf = ({ statements }: ScriptedDatabase) =>
  statements.filter(({ text }) => /^\s*begin\b/i.test(text));

/** What the text store asks when texts are put into a collection. */
export const storingTexts = (
  collectionId: string,
  erased = false,
): ExpectedStatement[] => [
  { statement: 'insert into text_scope', values: [collectionId] },
  {
    statement: 'from text_scope',
    values: [collectionId],
    answer: [{ erased }],
  },
];

export const storedText = (collectionId: string): ExpectedStatement => ({
  statement: 'insert into "stored_text"',
  values: [collectionId],
  times: 1,
});

/** The texts of these digests that are already live in the collection. */
export const liveTexts = (
  collectionId: string,
  digests: readonly string[],
  rows: Rows,
): ExpectedStatement => ({
  statement: 'select distinct on (digest)',
  values: [collectionId, digests],
  answer: rows,
});
