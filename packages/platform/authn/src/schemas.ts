import { z } from 'zod';

/** Browser-safe projection of the signed-in user, returned by `GET /api/me`. */
export const currentUserSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  email: z.string(),
  /** Opaque session-incarnation tag (`X-Offscreen-Owner`); never the native session id. */
  ownerTag: z.string().regex(/^v1\.player\.[0-9a-f]{64}$/),
});

export type CurrentUser = z.infer<typeof currentUserSchema>;
