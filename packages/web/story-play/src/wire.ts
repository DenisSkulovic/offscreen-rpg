import { z } from 'zod';
import { microusdSchema } from '@offscreen/story-play/renewal/schemas';

/* The browser's parse of what Story Play's response schemas do not own: the HTTP refusal and the change notice. */

/** The refusal's problem document: the code, and `until` or `maximum` where it has one. */
export const problemSchema = z.looseObject({
  status: z.int().min(400).max(599),
  code: z.string().min(1).max(64),
  until: z.string().optional(),
  maximum: microusdSchema.optional(),
});

/** A command's success body is only an acknowledgement; the story is read again. */
export const acknowledgementSchema = z.looseObject({});

/** A change notice names the story and nothing else (SP-100). */
export const changeNoticeSchema = z.looseObject({ storyId: z.string() });
