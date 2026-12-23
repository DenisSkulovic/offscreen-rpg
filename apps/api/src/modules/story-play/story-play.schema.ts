import {
  chooseInputSchema,
  requestIllustrationInputSchema,
  retryInputSchema,
  startInputSchema,
} from '@offscreen/story-play/schemas';
import { z } from 'zod';

export const numberParam = z.coerce.number().int().min(1);
/** A list's next page (API-14). */
export const pageQuery = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
});
export type PageQuery = z.infer<typeof pageQuery>;

export const clientKeyParam = startInputSchema.shape.clientKey;
export const offerQuery = z.strictObject({ mode: startInputSchema.shape.mode });
export type OfferQuery = z.infer<typeof offerQuery>;

// What each command's body holds beside its path.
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
export type ChoiceBody = z.infer<typeof choiceBody>;
/** A retry and an illustration request carry the same: the maximum shown. */
export type MaximumBody = z.infer<typeof retryBody>;
