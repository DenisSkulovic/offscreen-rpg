import type { CurrentUser } from '../schemas/current-user.schema.js';

export type AuthenticatedUser = Readonly<{ userId: string }>;

export type SessionResolution =
  | { status: 'authenticated'; actor: AuthenticatedUser; user: CurrentUser }
  | { status: 'unauthenticated' }
  | { status: 'unavailable' };

type SessionRead = Readonly<{
  disableCookieCache: boolean;
  disableRefresh: boolean;
}>;

/** What the session service uses of the auth product. */
export type SessionSource = Readonly<{
  ownerTagKey: Buffer;
  api: Readonly<{
    getSession(input: { headers: Headers; query: SessionRead }): Promise<{
      user: { id: string; name: string; email: string };
      session: { id: string; token: string };
    } | null>;
    revokeSession(input: {
      headers: Headers;
      body: { token: string };
    }): Promise<{ status: boolean }>;
  }>;
}>;
