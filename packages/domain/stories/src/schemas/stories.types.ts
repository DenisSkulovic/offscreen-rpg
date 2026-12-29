// Browser-safe Stories definitions. No server module.

import { z } from 'zod';

export const STORY_LIMITS = {
  /** Operation bound in UTF-16 code units; the table bounds code points (stricter here, never looser). */
  directionUnits: 24000,
  titleCodePoints: 200,
  keyChars: 128,
  maxReferences: 4,
} as const;

export const STORY_LIST_LIMITS = {
  defaultPage: 20,
  maxPage: 50,
  cursorChars: 512,
} as const;

/** The server fallback for a story without a title. */
export const UNTITLED_STORY_TITLE = 'Untitled story';

/** A title that a person gives: one line, kept without the white space around it (STY-79). */
export const storyTitleSchema = z
  .string()
  .trim()
  .refine(
    (title) =>
      // At least one character that is seen.
      /[^\p{C}\p{Z}\p{M}\p{Default_Ignorable_Code_Point}]/u.test(title) &&
      Array.from(title).length <= STORY_LIMITS.titleCodePoints &&
      // Line breaks, other control characters and halves of a surrogate pair.
      !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(title),
    { error: 'title must be 1..200 characters on one line' },
  );

/** A change of a story's title: the new one, and the one that was shown. */
export const renameStorySchema = z.strictObject({
  name: storyTitleSchema,
  replaces: z
    .string()
    .min(1)
    .max(STORY_LIMITS.titleCodePoints * 2),
});

export const renamedStorySchema = z.strictObject({ name: z.string() });
