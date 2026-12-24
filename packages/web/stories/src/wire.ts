import { microusdSchema } from '@offscreen/story-play/schemas';
import { problemSchema as apiProblemSchema } from '@offscreen/web-http';
import { z } from 'zod';

/** The developer controls the API reports; anything but `true` is absent. */
export const devCapabilitiesSchema = z
  .object({ inspect: z.boolean().catch(false) })
  .catch({ inspect: false });

/** The API's error body, with the `maximum` that `maximum_changed` carries. */
export const problemSchema = apiProblemSchema.extend({
  maximum: microusdSchema.optional(),
});

/** A command's success body is only an acknowledgement; the start is read again. */
export const acknowledgementSchema = z.looseObject({});
