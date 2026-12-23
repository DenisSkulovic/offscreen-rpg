import { z } from 'zod';

/** The session-incarnation tag format; the tag itself is derived in `session/owner-tag.rules.ts`. */
export const OWNER_TAG_PATTERN = /^v1\.player\.[0-9a-f]{64}$/;

/** Browser-safe projection of the signed-in user, returned by `GET /api/me`. */
export const currentUserSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  email: z.string(),
  /** Opaque session-incarnation tag (`X-Offscreen-Owner`); never the native session id. */
  ownerTag: z.string().regex(OWNER_TAG_PATTERN),
});

export type CurrentUser = z.infer<typeof currentUserSchema>;
