import { problemSchema as apiProblemSchema } from '@offscreen/web-http';
import { z } from 'zod';
import { microusdSchema } from '@offscreen/story-play/schemas';

/* The browser's parse of what Story Play's response schemas do not own: the HTTP refusal and the change notice. */

/** The API's error body, with the `maximum` that `maximum_changed` carries. */
export const problemSchema = apiProblemSchema.extend({
  maximum: microusdSchema.optional(),
});

/** A command's success body is only an acknowledgement; the story is read again. */
export const acknowledgementSchema = z.looseObject({});

/** A change notice names the story and nothing else (SP-100). */
export const changeNoticeSchema = z.looseObject({ storyId: z.string() });
