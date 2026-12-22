// Browser-safe Stories definitions and read shapes. Zod only: no server module.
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

/** `?cursor=&limit=`; the cursor is opaque. */
export const listStoriesQuerySchema = z.strictObject({
  cursor: z.string().min(1).max(STORY_LIST_LIMITS.cursorChars).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(STORY_LIST_LIMITS.maxPage)
    .optional(),
});
export type ListStoriesQuery = z.infer<typeof listStoriesQuerySchema>;

/** The Stories-owned part of a story summary. */
export const memberStorySchema = z.strictObject({
  storyId: z.uuid(),
  title: z.string().min(1),
  canRead: z.boolean(),
  canPlay: z.boolean(),
});
export type MemberStory = z.infer<typeof memberStorySchema>;

export const memberStoryPageSchema = z.strictObject({
  items: z.array(memberStorySchema).max(STORY_LIST_LIMITS.maxPage),
  nextCursor: z.string().max(STORY_LIST_LIMITS.cursorChars).optional(),
});
export type MemberStoryPage = z.infer<typeof memberStoryPageSchema>;
