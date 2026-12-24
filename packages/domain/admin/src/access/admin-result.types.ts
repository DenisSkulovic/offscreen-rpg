import type { AdminRefusalCode } from '../schemas/index.js';

/** The host's fresh look at the request's own session. */
export type SessionCheck =
  'current' | 'changed' | 'unauthenticated' | 'unavailable';

/** Built by the host from its verified session, never from request input. */
export type AdminCaller = Readonly<{
  actorId: string;
  recheckSession: () => Promise<SessionCheck>;
}>;

export type AdminRefusal = Readonly<{ ok: false; code: AdminRefusalCode }>;
export type AdminResult<T> = Readonly<{ ok: true; value: T }> | AdminRefusal;
