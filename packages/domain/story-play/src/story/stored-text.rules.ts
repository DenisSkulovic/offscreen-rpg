import { StoryErased } from './story-play.errors.js';

/** How Story Play reads a stored text (SP-164): `missing` and `corrupt` both read as `corrupt`. */
export type ContentState = 'present' | 'erased' | 'corrupt';

/** What the text store holds under a text id of the story. */
export interface TextRead {
  readonly state: 'present' | 'erased' | 'missing' | 'corrupt';
  readonly text?: string | undefined;
}

/** The store's answers by the id each was asked for. */
export const readsById = (
  reads: readonly (TextRead & { readonly id: string })[],
): ReadonlyMap<string, TextRead> =>
  new Map(reads.map((read) => [read.id, read]));

/** The words of a text the store has; none for any other state. */
export const readText = (read: TextRead | undefined): string | undefined =>
  read?.state === 'present' ? read.text : undefined;

/** A text the store does not report as present with its words, or as erased, is corrupt. */
export function contentState(read: TextRead | undefined): ContentState {
  if (readText(read) !== undefined) {
    return 'present';
  }
  return read?.state === 'erased' ? 'erased' : 'corrupt';
}

/** The id of the one text just saved; an erased write is never a live result (SP-204). */
export function storedTextId(
  storyId: string,
  {
    erased,
    ids,
  }: { readonly erased: boolean; readonly ids: readonly string[] },
): string {
  if (erased) {
    throw new StoryErased(storyId);
  }
  const [id] = ids;
  if (id === undefined) {
    throw new Error('the text store returned no id');
  }
  return id;
}
