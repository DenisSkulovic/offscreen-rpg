import { z } from 'zod';

/** Browser-safe projection of the signed-in user, returned by `GET /api/me`. */
export const currentUserSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  email: z.string(),
});

export type CurrentUser = z.infer<typeof currentUserSchema>;
