import type {
  ExpectedStatement,
  ScriptedAnswer,
  ScriptedDatabase,
  Statement,
} from '@offscreen/db/testing';
import { listQueryTerms } from '../../src/reading/search/query.rules.js';

/** The package's own statements, scripted by name with the parameters each must carry. */

type Rows = readonly Record<string, unknown>[];

interface Ref {
  readonly collectionId: string;
  readonly edition: number;
}

/** The statement deadline a search sets before each query. */
export const searchDeadline: ExpectedStatement = {
  statement: "set_config( 'statement_timeout'",
};

/** The isolation level that a transaction names. */
export function isolation(level: string): ExpectedStatement {
  return {
    statement: "current_setting('transaction_isolation')",
    answer: [{ level }],
  };
}

/** The check that an exact edition exists. */
export function editionCheck(
  { collectionId, edition }: Ref,
  exists = true,
): ExpectedStatement {
  return {
    statement: /^select "edition" from "collection_edition" where/,
    values: [collectionId, edition],
    answer: exists ? [{ edition }] : [],
  };
}

/** The documents live at an edition; `asked` is what else the read filters by. */
export function liveDocuments(
  { collectionId, edition }: Ref,
  rows: Rows,
  ...asked: unknown[]
): ExpectedStatement {
  return {
    statement: 'from "collection_document_version"',
    values: [collectionId, edition + 1, edition, ...asked],
    answer: rows,
  };
}

/** The bodies a collection has indexed, of the texts asked for. */
export function indexedTexts(
  collectionId: string,
  textIds: readonly string[],
  rows: Rows,
): ExpectedStatement {
  return {
    statement: 'FROM collection_search_text INNER JOIN stored_text',
    values: [collectionId, textIds],
    answer: rows,
  };
}

/** The stored chain of each text asked for. */
export function storedChains(
  collectionId: string,
  textIds: readonly string[],
  rows: Rows,
): ExpectedStatement {
  return {
    statement: 'WITH RECURSIVE',
    values: [collectionId, textIds],
    answer: rows,
  };
}

/** A collection's own row, as an edit locks it. */
export function lockedRoot(
  collectionId: string,
  rows: Rows,
): ExpectedStatement {
  return {
    statement: /from "document_collection" .* for update$/,
    values: [collectionId],
    answer: rows,
  };
}

/** An active ordinary collection, as an operation locks it, with what a case changes. */
export function ordinaryRoot(
  collectionId: string,
  changes: object = {},
): ExpectedStatement {
  return lockedRoot(collectionId, [
    {
      id: collectionId,
      mode: 'ordinary',
      retiredAt: null,
      managerScopeId: null,
      ...changes,
    },
  ]);
}

/** The record of an operation id that arrived before, or none. */
export function receiptRead(
  collectionId: string,
  operationId: string,
  rows: Rows = [],
): ExpectedStatement {
  return {
    statement: 'from "collection_operation"',
    values: [collectionId, operationId],
    answer: rows,
  };
}

/** The tables written, in the order of their statements. */
export function writtenTables(queries: readonly Statement[]): string[] {
  return queries
    .map(
      ({ text }) =>
        /^\s*(?:insert into|update|delete from)\s+"?(\w+)/i.exec(text)?.[1],
    )
    .filter((table) => table !== undefined);
}

export function membership(
  collectionId: string,
  userId: string,
  role: string | undefined,
): ExpectedStatement {
  return {
    statement: /^select .*from "collection_grant"/,
    values: [collectionId, userId],
    answer: role === undefined ? [] : [{ role }],
  };
}

/** Whether an edition is indexed for search. */
export function indexedEdition(
  { collectionId, edition }: Ref,
  indexed: boolean,
): ExpectedStatement {
  return {
    statement: 'FROM collection_indexed_edition',
    values: [collectionId, edition],
    answer: [{ indexed }],
  };
}

/** The ranking of on-demand bodies. */
export function ranking(
  term: string,
  answer: ScriptedAnswer,
): ExpectedStatement {
  return {
    statement: 'jsonb_to_recordset',
    values: [listQueryTerms(term).join(' | ')],
    answer,
  };
}

/** The transactions that began, as the BEGIN statements the driver received. */
export function beginsOf({ statements }: ScriptedDatabase): Statement[] {
  return statements.filter(({ text }) => /^\s*begin\b/i.test(text));
}

/** What the text store asks when texts are put into a collection. */
export function storingTexts(
  collectionId: string,
  erased = false,
): ExpectedStatement[] {
  return [
    { statement: 'INSERT INTO text_scope', values: [collectionId] },
    {
      statement: 'FROM text_scope',
      values: [collectionId],
      answer: [{ erased }],
    },
  ];
}

export function storedText(collectionId: string): ExpectedStatement {
  return {
    statement: 'insert into "stored_text"',
    values: [collectionId],
    times: 1,
  };
}

/** The texts of these digests that are already live in the collection. */
export function liveTexts(
  collectionId: string,
  digests: readonly string[],
  rows: Rows,
): ExpectedStatement {
  return {
    statement: 'SELECT DISTINCT ON (digest)',
    values: [collectionId, digests],
    answer: rows,
  };
}
