import { createAuthnServices, deriveOwnerTag } from '@offscreen/authn';
import { createApp } from '../../dist/src/app.js';
import { inMemory } from './in-memory.mjs';

const ORIGIN = 'http://localhost:3000';
export const ID = '11111111-1111-4111-8111-111111111111';

/** The real app with a signed-in session and fake package operations. */
export async function withApp(options, run) {
  const database = {
    close: async () => {
      void 0;
    },
    db: options.db ?? {},
  };
  const { auth, sessions } = createAuthnServices(database.db, {
    origin: ORIGIN,
    secret: 'library-routes-only-placeholder-secret-12',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  // As the real one: a request without the session cookie has no session.
  auth.api.getSession = async ({ headers }) =>
    (headers.get?.('cookie') ?? headers.cookie)
      ? {
          user: { id: 'user-1', name: 'Ada', email: 'ada@example.com' },
          session: { id: 's-1' },
        }
      : null;
  const app = await createApp(database, { auth, sessions }, ORIGIN, options);
  const { fetch, url } = await inMemory(app);
  const owner = deriveOwnerTag(auth.ownerTagKey, 'user-1', 's-1');
  try {
    const raw = (path, init = {}) =>
      fetch(`${url}/api/${path}`, {
        ...init,
        headers: {
          ...init.headers,
          cookie: 'x.session_token=1',
          origin: ORIGIN,
          'x-offscreen-owner': owner,
        },
      });
    const get = async (path) => {
      const response = await raw(path);
      return {
        status: response.status,
        headers: response.headers,
        body: await response.json(),
      };
    };
    await run(get, owner, raw, { fetch, url });
  } finally {
    await app.close();
  }
}
