import type { Executor, Tx } from '@offscreen/db';
import {
  prepareText,
  putTexts,
  readTexts as readStoreTexts,
  type PreparedText,
} from '@offscreen/text-versioning/store';

export { prepareText, type PreparedText };

/** What a text id of the story holds, as the store reports it (SP-164). */
export type StoredText =
  | { readonly state: 'present'; readonly text: string }
  | { readonly state: 'erased' | 'missing' | 'corrupt' };

/** How Story Play reads a stored text (SP-164): `missing` and `corrupt` both read as `corrupt`. */
export type ContentState = 'present' | 'erased' | 'corrupt';

export const contentState = (text: StoredText | undefined): ContentState =>
  text?.state === 'present' || text?.state === 'erased'
    ? text.state
    : 'corrupt';

/**
 * Stores one text in the story's scope and returns its id. The caller holds the story's lock
 * (`lockStoryRoot`); an erased story stores the text already erased.
 */
export async function putText(
  tx: Tx,
  storyId: string,
  prepared: PreparedText,
): Promise<string> {
  const { ids } = await putTexts(tx, storyId, [prepared]);
  const [id] = ids;
  if (id === undefined) {
    throw new Error('the text store returned no id');
  }
  return id;
}

/** The state of each text id of the story, by id. */
export async function readTexts(
  db: Executor,
  storyId: string,
  ids: readonly string[],
): Promise<Map<string, StoredText>> {
  return new Map(
    (await readStoreTexts(db, storyId, ids)).map(({ id, state, text }) => [
      id,
      state === 'present' && text !== undefined
        ? { state, text }
        : { state: state === 'present' ? 'corrupt' : state },
    ]),
  );
}
