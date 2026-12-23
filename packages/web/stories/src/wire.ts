import { microusdSchema } from '@offscreen/story-play/schemas';
import { problemSchema as apiProblemSchema } from '@offscreen/web-http';
import { z } from 'zod';

function flagOf(value: unknown, key: string): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    Reflect.get(value, key) === true
  );
}

/** The developer controls the API reports; anything but `true` is absent. */
export const devCapabilitiesSchema = {
  safeParse: (value: unknown) => ({
    success: true as const,
    data: {
      inspect: flagOf(value, 'inspect'),
      hold: flagOf(value, 'hold'),
    },
  }),
};

/** The API's error body, with the `maximum` that `maximum_changed` carries. */
export const problemSchema = apiProblemSchema.extend({
  maximum: microusdSchema.optional(),
});

/** A command's success body is only an acknowledgement; the start is read again. */
export const acknowledgementSchema = z.looseObject({});
