import { catalogueProfilesSchema } from '@offscreen/story-play/schemas';
import { z } from 'zod';
import type { StartDraft } from './start.types';
import { isEdited } from './storyteller-choice';
import {
  keepTypedText,
  readRawTypedText,
  removeTypedText,
} from './typed-text-store';

/** Not strict: a field that a release drops must not lose what was typed. */
const choiceSchema = z.object({
  profile: z.object(catalogueProfilesSchema.shape.items.element.shape),
  prompt: z.string(),
});

/**
 * Every text as typed, however long: the bounds are those of a start, not of keeping it. The
 * writer and the Story Prompt are read on their own, and each other part falls back to empty, so
 * that a release which changes one of them does not lose the rest (STW-103).
 */
const entrySchema = z.object({
  writer: z.string(),
  premise: z.string().catch(''),
  chosen: choiceSchema.optional().catch(undefined),
  drafts: z.record(z.string(), choiceSchema).catch({}),
  references: z
    .array(z.object({ collectionId: z.string(), title: z.string() }))
    .catch([]),
  starter: z
    .object({ key: z.string(), title: z.string() })
    .optional()
    .catch(undefined),
});

type Typed = Pick<
  StartDraft,
  'premise' | 'chosen' | 'drafts' | 'references' | 'starter'
>;

/** What this account typed here; nothing for another, or for an entry that cannot be read. */
export function readTypedText(accountTag: string): Typed | null {
  try {
    const { writer, chosen, starter, ...typed } = entrySchema.parse(
      JSON.parse(readRawTypedText() ?? ''),
    );
    return writer === accountTag ? { ...typed, chosen, starter } : null;
  } catch {
    return null;
  }
}

/** A form with nothing typed or chosen in it keeps no entry. */
export function keepDraft(accountTag: string, draft: StartDraft) {
  const { premise, chosen, drafts, references, starter } = draft;
  const isEmpty =
    premise === '' &&
    !chosen &&
    !starter &&
    references.length === 0 &&
    !Object.values(drafts).some(isEdited);
  keepTypedText(
    isEmpty
      ? 'remove'
      : { writer: accountTag, premise, chosen, drafts, references, starter },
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
    // No entry, or one that names no writer, which the next page of an account removes.
  }
}
