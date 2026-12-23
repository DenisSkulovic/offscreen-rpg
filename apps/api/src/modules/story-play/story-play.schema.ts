import {
  chooseInputSchema,
  requestIllustrationInputSchema,
  retryInputSchema,
} from '@offscreen/story-play/schemas';
import { z } from 'zod';

export const numberParam = z.coerce.number().int().min(1);
export const cursorQuery = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
  before: z.string().min(1).max(512).optional(),
});
export type CursorQuery = z.infer<typeof cursorQuery>;

// What each command's body holds beside its path. These describe it; Story Play validates it.
export const choiceBody = chooseInputSchema.omit({
  storyId: true,
  passage: true,
});
export const retryBody = retryInputSchema.omit({
  storyId: true,
  attemptId: true,
});
export const illustrationBody = requestIllustrationInputSchema.omit({
  storyId: true,
  passage: true,
});

export const pageQuery = z.unknown();
export const clientKeyParam = z.unknown();
export const modeParam = z.unknown();
