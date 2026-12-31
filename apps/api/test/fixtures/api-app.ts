// The assembled API over a database that answers nothing, with the session each case decides.
import {
  createAuthnServices,
  deriveOwnerTag,
  type AuthnServices,
} from '@offscreen/authn';
import type { Database } from '@offscreen/db';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp, type CreateAppOptions } from '../../src/app.js';
import { inMemory, type Client } from './in-memory.js';
import { stub } from './stub.js';

export const ORIGIN = 'http://localhost:3000';
export const COOKIE = 'x.session_token=1';

/** What Better Auth finds behind a session cookie, as far as the API reads it. */
export type Found = Readonly<{
  user: Readonly<{ id: string; name: string; email: string }>;
  session: Readonly<{ id: string }>;
}>;
export type Lookup = (headers: Headers) => Promise<Found | null>;

export const SIGNED_IN: Found = {
  user: { id: 'user-1', name: 'Ada', email: 'ada@example.com' },
  session: { id: 's-1' },
};

export const signedIn: Lookup = () => Promise.resolve(SIGNED_IN);

/** As the real one: a request without the session cookie has no session. */
export const byCookie: Lookup = (headers) =>
  Promise.resolve(headers.has('cookie') ? SIGNED_IN : null);

export const database = (parts: Partial<Database> = {}): Database =>
  stub<Database>({
    db: stub<Database['db']>({}),
    close: () => Promise.resolve(),
    ...parts,
  });

/**
 * The store as sign-in sees it beside a stood-in session: no account is closed, and that one read
 * never reaches the database under test, so a case can still assert that nothing else touched it.
 */
function withOpenAccounts(db: Database['db']): Database['db'] {
  const noClosure = () => Promise.resolve({ rowCount: 0, rows: [] });
  return new Proxy(db, {
    get: (target, member): unknown =>
      member === 'execute' ? noClosure : Reflect.get(target, member),
  });
}

/** The real sign-in services; `lookup` replaces their read of the stored session and its closure. */
export function authnOver(db: Database['db'], lookup?: Lookup): AuthnServices {
  const services = createAuthnServices(
    lookup ? withOpenAccounts(db) : db,
    {
      origin: ORIGIN,
      secret: 'api-integration-only-placeholder-secret-12',
      githubClientId: 'test',
      githubClientSecret: 'test',
    },
    { warn: () => undefined, error: () => undefined },
  );
  if (lookup) {
    const sessions: {
      getSession(asked: { headers: Headers }): Promise<Found | null>;
    } = services.auth.api;
    sessions.getSession = ({ headers }) => lookup(headers);
  }
  return services;
}

export const ownerTag = (
  { auth }: AuthnServices,
  { user, session }: Found = SIGNED_IN,
): string =>
  deriveOwnerTag(auth.ownerTagKey, {
    userId: user.id,
    sessionId: session.id,
  });

export type Served = Client &
  Readonly<{ app: NestExpressApplication; owner: string }>;

/** Runs `run` against the real app, answered in memory, and closes the app. */
export async function withApp(
  {
    lookup,
    over = database(),
    prepare,
    ...options
  }: CreateAppOptions &
    Readonly<{
      lookup?: Lookup | undefined;
      over?: Database;
      /** Before the app is initialized. */
      prepare?: (app: NestExpressApplication) => void;
    }>,
  run: (served: Served) => Promise<void>,
): Promise<void> {
  const authn = authnOver(over.db, lookup);
  const app = await createApp(over, authn, ORIGIN, options);
  prepare?.(app);
  try {
    await run({ ...(await inMemory(app)), app, owner: ownerTag(authn) });
  } finally {
    await app.close();
  }
}
