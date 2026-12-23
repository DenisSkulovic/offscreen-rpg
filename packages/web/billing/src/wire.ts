import { z } from 'zod';

export const redirectSchema = z.strictObject({
  url: z.url({ protocol: /^https$/ }),
});

export const BILLING_PATH = '/api/billing';
