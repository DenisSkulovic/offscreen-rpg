import type { Executor, Tx } from '@offscreen/db';
import {
  createTextStore,
  type PreparedText,
} from '@offscreen/text-versioning/store';

export type { PreparedText };

/** The one store of Story Play, whose stories are its scopes. */
export const storyTexts = createTextStore();
export const prepareText = storyTexts.prepareText.bind(storyTexts);

/** The story was erased: work that meets it stores nothing and is cancelled (SP-204). */
export class StoryErased extends Error {
  constructor(storyId: string) {
    super(`story ${storyId} is erased`);
    this.name = 'StoryErased';
  }
}

/** Throws `StoryErased` when the story is erased; the caller holds `lockRoot`, so erasure cannot interleave. */
export async function assertStoryLive(tx: Tx, storyId: string): Promise<void> {
  if (await storyTexts.isScopeErased(tx, storyId)) {
    throw new StoryErased(storyId);
  }
}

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
 * (`lockRoot`) and has checked the story is live; an erased write is never a live result,
 * so it throws `StoryErased` (the backstop of `assertStoryLive`).
 */
export async function putText(
  tx: Tx,
  storyId: string,
  prepared: PreparedText,
): Promise<string> {
  const { erased, ids } = await storyTexts.putTexts(tx, storyId, [prepared]);
  if (erased) {
    throw new StoryErased(storyId);
  }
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
  const read = await storyTexts.readTexts(db, storyId, ids);
  return new Map(
    read.map(({ id, state, text }) => [
      id,
      state === 'present' && text !== undefined
        ? { state, text }
        : { state: state === 'present' ? 'corrupt' : state },
    ]),
  );
}
