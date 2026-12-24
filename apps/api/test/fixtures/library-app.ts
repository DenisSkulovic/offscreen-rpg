import type { CreateAppOptions } from '../../src/app.js';
import { byCookie, COOKIE, ORIGIN, withApp as serve } from './api-app.js';
import { bodyOf, type Client } from './in-memory.js';

export const ID = '11111111-1111-4111-8111-111111111111';

export type SignedInClient = Client &
  Readonly<{
    owner: string;
    raw: (
      path: string,
      init?: Omit<RequestInit, 'headers'> & {
        headers?: Record<string, string>;
      },
    ) => Promise<Response>;
    get: (path: string) => Promise<{
      status: number;
      headers: Headers;
      body: Record<string, unknown>;
    }>;
  }>;

/** The real app with a signed-in session and fake package operations. */
export async function withApp(
  options: CreateAppOptions,
  run: (client: SignedInClient) => Promise<void>,
): Promise<void> {
  await serve(
    { ...options, lookup: byCookie },
    async ({ fetch, url, owner }) => {
      const raw: SignedInClient['raw'] = (path, init = {}) =>
        fetch(`${url}/api/${path}`, {
          ...init,
          headers: {
            ...init.headers,
            cookie: COOKIE,
            origin: ORIGIN,
            'x-offscreen-owner': owner,
          },
        });
      const get: SignedInClient['get'] = async (path) => {
        const response = await raw(path);
        const { status, headers } = response;
        return { status, headers, body: await bodyOf(response) };
      };
      await run({ get, raw, owner, fetch, url });
    },
  );
}
