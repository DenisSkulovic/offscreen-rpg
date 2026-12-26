import { z } from 'zod';

/** Where Checkout and the Portal send the person. */
export const redirectSchema = z.strictObject({
  url: z.url({ protocol: /^https$/ }),
});
