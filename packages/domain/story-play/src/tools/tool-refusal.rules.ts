import { LocalToolRefusal } from '@offscreen/agents/composition';

/** SP-285: what to do about each refusal of a read of the Library or the passages. */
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
    'invalid_query',
    'Search for at least one ordinary word, and fewer of them if the query is long.',
  ],
  ['invalid_cursor', 'Start again without a cursor.'],
]);

export const refuse = (code: string): never => {
  throw new LocalToolRefusal('recoverable', code, WHAT_TO_DO.get(code));
};
