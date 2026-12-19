import { microusdSchema } from '@offscreen/story-play/renewal/schemas';
import { z } from 'zod';

/** The refusal's problem document: the code, and `until` or `maximum` where it has one. */
export const problemSchema = z.looseObject({
  status: z.int().min(400).max(599),
  code: z.string().min(1).max(64),
  until: z.string().optional(),
  maximum: microusdSchema.optional(),
});

/** A command's success body is only an acknowledgement; the start is read again. */
export const acknowledgementSchema = z.looseObject({});
