import { z } from 'zod';

/** Where Checkout and the Portal send the participant. */
export const redirectSchema = z.strictObject({
  url: z.url({ protocol: /^https$/ }),
});
