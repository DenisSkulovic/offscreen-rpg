import { createAuth, deriveOwnerTag } from '@offscreen/authn';
import { createApp } from '../../dist/src/app.js';

const { fetch } = globalThis;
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
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'library-routes-only-placeholder-secret-12',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  auth.api.getSession = async () => ({
    user: { id: 'user-1', name: 'Ada', email: 'ada@example.com' },
    session: { id: 's-1' },
  });
  const app = await createApp(database, auth, ORIGIN, options);
  await app.listen(0, '127.0.0.1');
  const owner = deriveOwnerTag(auth.ownerTagKey, 'user-1', 's-1');
  try {
    const url = await app.getUrl();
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
    await run(get, owner, raw);
  } finally {
    await app.close();
  }
}
