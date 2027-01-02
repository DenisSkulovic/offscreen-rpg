import { LocalToolRefusal } from '@offscreen/agents/composition';
import type { EditionRef } from '@offscreen/document-collections';
import type { LibraryRefusalCode } from '../reading/library-reading.rules.js';
import { ANSWER_BYTES, type LibraryToolScope } from './library-tools.types.js';

/** LIB-26: what to do about each refusal of a tool. */
const WHAT_TO_DO = {
  'not-found':
    'There is nothing there; take a path that a listing or search gives, or an edition that library_history gives for that path.',
  not_available: 'This Library cannot be read; go on without it.',
  'unknown-library':
    'No such Library; leave library out for your own, or name a reference listed under References.',
  invalid_query:
    'Search for at least one ordinary word, at most 32 different ones and 1,000 characters.',
  invalid_cursor: 'Start again without a cursor.',
} satisfies Record<LibraryRefusalCode, string>;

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

export const refuse = (code: LibraryRefusalCode): never => {
  throw new LocalToolRefusal('recoverable', code, WHAT_TO_DO[code]);
};

/** The edition a history goes on before, given as the cursor of its previous page (LIB-22). */
export function beforeEditionOf(cursor?: string): number | undefined {
  if (cursor === undefined) {
    return undefined;
  }
  return /^[1-9]\d{0,8}$/.test(cursor)
    ? Number(cursor)
    : refuse('invalid_cursor');
}

/** The answer over as many entries, from the first, as its bytes hold (LIB-45). */
export function fitAnswer<Entry, Answer>(
  entries: readonly Entry[],
  answerOf: (shown: Entry[]) => Answer,
): Answer {
  let count = entries.length;
  let answer = answerOf(entries.slice(0, count));
  while (Buffer.byteLength(JSON.stringify(answer)) > ANSWER_BYTES) {
    count -= 1;
    answer = answerOf(entries.slice(0, count));
  }
  return answer;
}
