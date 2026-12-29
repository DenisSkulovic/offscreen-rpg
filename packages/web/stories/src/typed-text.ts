import { catalogueProfilesSchema } from '@offscreen/story-play/schemas';
import { z } from 'zod';
import type { StartDraft } from './start.types';
import { isEdited } from './storyteller-choice';
import {
  keepTypedText,
  readRawTypedText,
  removeTypedText,
} from './typed-text-store';

const choiceSchema = z.strictObject({
  profile: catalogueProfilesSchema.shape.items.element,
  prompt: z.string(),
});

/** Every text as typed, however long: the bounds are those of a start, not of keeping it. */
const entrySchema = z.strictObject({
  writer: z.string(),
  premise: z.string(),
  chosen: choiceSchema.optional(),
  drafts: z.record(z.string(), choiceSchema),
  references: z.array(
    z.strictObject({ collectionId: z.string(), title: z.string() }),
  ),
});

type Typed = Pick<StartDraft, 'premise' | 'chosen' | 'drafts' | 'references'>;

/** What this account typed here; nothing for another, or for an entry that cannot be read. */
export function readTypedText(accountTag: string): Typed | null {
  try {
    const { writer, chosen, ...typed } = entrySchema.parse(
      JSON.parse(readRawTypedText() ?? ''),
    );
    return writer === accountTag ? { ...typed, chosen } : null;
  } catch {
    return null;
  }
}

/** A form with nothing typed or chosen in it keeps no entry. */
export function keepDraft(accountTag: string, draft: StartDraft) {
  const { premise, chosen, drafts, references } = draft;
  const isEmpty =
    premise === '' &&
    !chosen &&
    references.length === 0 &&
    !Object.values(drafts).some(isEdited);
  keepTypedText(
    isEmpty
      ? 'remove'
      : { writer: accountTag, premise, chosen, drafts, references },
  );
}

/** After a start with this Story Prompt was accepted. A prompt changed since is kept (STW-102). */
export function forgetUsedText(prompt: string) {
  try {
    const { premise } = entrySchema.parse(JSON.parse(readRawTypedText() ?? ''));
    if (premise === prompt) {
      removeTypedText();
    }
  } catch {
    removeTypedText();
  }
}
