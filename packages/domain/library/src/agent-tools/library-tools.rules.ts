import { LocalToolRefusal } from '@offscreen/agents/composition';
import type { EditionRef } from '@offscreen/document-collections';
import type { LibraryToolScope } from './library-tools.types.js';

/** LIB-26: what to do about each refusal of a tool. */
const WHAT_TO_DO: ReadonlyMap<string, string> = new Map([
  [
    'not-found',
    'There is nothing there; take a path or version that a listing or search gives.',
  ],
  [
    'unknown-library',
    'No such Library; leave library out for your own, or name a reference listed under References.',
  ],
  [
    'invalid_query',
    'Search for at least one ordinary word, and fewer of them if the query is long.',
  ],
  ['invalid_cursor', 'Start again without a cursor.'],
]);

/** The Library a call names: its own, or a reference by collection id or alias; none is unknown. */
export function chooseLibrary(
  scope: LibraryToolScope,
  library?: string,
): EditionRef | undefined {
  if (library === undefined || library === scope.own.collectionId) {
    return scope.own;
  }
  return scope.references.find(
    (r) => r.collectionId === library || r.alias === library,
  );
}

export const refuse = (code: string): never => {
  throw new LocalToolRefusal('recoverable', code, WHAT_TO_DO.get(code));
};
