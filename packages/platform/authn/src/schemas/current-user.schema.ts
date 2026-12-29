import { z } from 'zod';

export type CurrentUser = z.infer<typeof currentUserSchema>;

/** The format of a session's tag, which `session/owner-tag.rules.ts` derives. */
export const OWNER_TAG_PATTERN = /^v1\.player\.[0-9a-f]{64}$/;

/** The format of a user's tag, which `session/account-tag.rules.ts` derives. */
const ACCOUNT_TAG_PATTERN = /^v1\.account\.[0-9a-f]{64}$/;

/** What the browser may know of the signed-in user, returned by `GET /api/me`. */
export const currentUserSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  email: z.string(),
  ownerTag: z.string().regex(OWNER_TAG_PATTERN),
  accountTag: z.string().regex(ACCOUNT_TAG_PATTERN),
});
