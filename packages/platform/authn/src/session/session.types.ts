import type { CurrentUser } from '../schemas/current-user.schema.js';

export type SessionResolution =
  | { readonly kind: 'authenticated'; readonly user: CurrentUser }
  /** A stored session of a closed account: it opens nothing but restoring (AN-118, AN-120). */
  | {
      readonly kind: 'closed';
      readonly user: CurrentUser;
      readonly sessionId: string;
      readonly closedAt: Date;
      readonly restorableUntil: Date;
    }
  | { readonly kind: 'unauthenticated' }
  | { readonly kind: 'unavailable' };

/** A session as the SDK finds it, as far as this package reads it. */
export interface FoundSession {
  readonly user: {
    readonly id: string;
    readonly name: string;
    readonly email: string;
  };
  readonly session: { readonly id: string; readonly token: string };
}

/** What the session service uses of the Better Auth instance. */
export interface SessionSource {
  readonly ownerTagKey: Buffer;
  readonly accountTagKey: Buffer;
  readonly api: {
    readonly getSession: (input: {
      readonly headers: Headers;
      readonly query: {
        readonly disableCookieCache: boolean;
        readonly disableRefresh: boolean;
      };
    }) => Promise<FoundSession | null>;
    readonly revokeSession: (input: {
      readonly headers: Headers;
      readonly body: { readonly token: string };
    }) => Promise<{ readonly status: boolean }>;
  };
}
