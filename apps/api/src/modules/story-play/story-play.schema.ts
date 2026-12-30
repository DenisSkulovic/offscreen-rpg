import {
  beginStoryInputSchema,
  changePromptInputSchema,
  chooseInputSchema,
  keepSetupInputSchema,
  requestOfferedIllustrationInputSchema,
  startInputSchema,
} from '@offscreen/story-play/schemas';
import { z } from 'zod';
import { uuidParam } from '../../http/validation.pipe.js';

/** A passage's number, at most the largest that the database holds (API-14). */
export const numberParam = z.coerce.number().int().min(1).max(2_147_483_647);
/** The passage of a Library's route: 0 stands for the setup (API-118). */
export const libraryNumberParam = z.coerce
  .number()
  .int()
  .min(0)
  .max(2_147_483_647);
/** A list's next page (API-90). */
export const pageQuery = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
});
export type PageQuery = z.infer<typeof pageQuery>;
/** The page mark of a list of passages is a passage number. */
export const passagePageQuery = pageQuery.extend({
  cursor: pageQuery.shape.cursor.refine(
    (mark) => mark === undefined || numberParam.safeParse(mark).success,
  ),
});

export const clientKeyParam = startInputSchema.shape.clientKey;
export const offerQuery = z.strictObject({ mode: startInputSchema.shape.mode });
export type OfferQuery = z.infer<typeof offerQuery>;

// What each command's body holds beside its path.
export const choiceBody = chooseInputSchema.omit({
  storyId: true,
  passage: true,
});
export type ChoiceBody = z.infer<typeof choiceBody>;

/** The number of an offered picture, and the attempt that a request for it names (API-120). */
export const pictureParams = z.strictObject({
  storyId: uuidParam,
  number: numberParam,
  offer: z.coerce
    .number()
    .pipe(requestOfferedIllustrationInputSchema.shape.offer),
});
export type PictureParams = z.infer<typeof pictureParams>;
export const pictureBody = requestOfferedIllustrationInputSchema.pick({
  lastAttempt: true,
});
export type PictureBody = z.infer<typeof pictureBody>;

// The commands before the story begins (API-114).
/** Another setup and the first passage carry, beside their path, the revision of the Story Prompt shown. */
export const paidSetupBody = beginStoryInputSchema.pick({ revision: true });
export const promptBody = changePromptInputSchema.omit({ storyId: true });
export const keepBody = keepSetupInputSchema.omit({
  storyId: true,
  setup: true,
});
export type PromptBody = z.infer<typeof promptBody>;
export type KeepBody = z.infer<typeof keepBody>;
export type PaidSetupBody = z.infer<typeof paidSetupBody>;
