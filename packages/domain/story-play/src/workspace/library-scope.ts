import { z } from 'zod';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import {
  type DocumentHistoryVersion,
  type EditionRef,
  createDocumentCollectionServices,
} from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';

const content = createDocumentCollectionServices();

/** One Library the Storyteller reads, at the edition the step captured (SP-55). */
interface LibraryScope extends EditionRef {
  readonly alias: string;
}

export interface LibraryToolsOptions {
  readonly db: Db;
  /** The story's own Library as of the step's base. */
  readonly own: EditionRef;
  /** The reference Libraries of the capture, each at its captured edition. */
  readonly references: readonly LibraryScope[];
}

/** SP-229: the arguments the Library tools share. */
export const libraryArgument = z
  .string()
  .max(200)
  .describe(
    "A reference Library's name, as listed under References. Omit for this story's own Library.",
  )
  .optional();

export const documentPathArgument = z
  .string()
  .min(1)
  .max(1000)
  .describe(
    'The Library path of the document, as library_list or library_search gives it.',
  );

export const allow = (): Promise<void> => Promise.resolve();

/** SP-57: what to do about each refusal of a read of the Library or the passages. */
const WHAT_TO_DO: ReadonlyMap<string, string> = new Map([
  [
    'not-found',
    'There is nothing there; take a path, version or passage number that a listing or search gives.',
  ],
  [
    'unknown-library',
    'No such Library; leave library out for your own, or name a reference listed under References.',
  ],
  [
    'invalid-query',
    'Search for at least one ordinary word, and fewer of them if the query is long.',
  ],
  ['invalid-cursor', 'Start again without a cursor.'],
]);

export const refuse = (code: string): never => {
  throw new LocalToolRefusal('recoverable', code, WHAT_TO_DO.get(code));
};

/** The Library a call names: the story's own, or a reference by collection id or alias. */
export function scopeOf(
  options: LibraryToolsOptions,
  library?: string,
): EditionRef {
  if (library === undefined || library === options.own.collectionId) {
    return options.own;
  }
  const found = options.references.find(
    (r) => r.collectionId === library || r.alias === library,
  );
  return found ?? refuse('unknown-library');
}

/** One REPEATABLE READ snapshot per call, so every read of the call sees one committed state. */
export const inSnapshot = <T>(
  db: Db,
  read: (tx: Tx) => Promise<T>,
): Promise<T> => db.transaction(read, { isolationLevel: 'repeatable read' });

/** The document at an exact path as of the edition, or a refusal. */
export async function documentAt(tx: Tx, ref: EditionRef, path: string) {
  const page = await content.reading.listDocumentsByPathAt(tx, {
    ref,
    path,
    limit: 1,
    authorize: allow,
  });
  const found = page.kind === 'ok' ? page.documents[0] : undefined;
  return found ?? refuse('not-found');
}

/** The versions of a document up to the edition, oldest first. */
export async function versionsOf(
  tx: Tx,
  ref: EditionRef,
  documentId: string,
): Promise<DocumentHistoryVersion[]> {
  const newestFirst: DocumentHistoryVersion[] = [];
  let beforeEdition: number | undefined;
  do {
    const page = await content.reading.readDocumentHistory(
      tx,
      ref,
      documentId,
      {
        authorize: allow,
        beforeEdition,
      },
    );
    if (page.kind !== 'ok') {
      return refuse('not-found');
    }
    newestFirst.push(...page.versions);
    beforeEdition = page.nextBeforeEdition;
  } while (beforeEdition !== undefined);
  return newestFirst.reverse();
}
