import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
export const USER = {
  id: 'u1',
  name: 'Ada',
  email: 'ada@example.com',
  ownerTag: OWNER_TAG,
};

export interface StubApi {
  readonly port: number;
  /** Delay before `/api/me` answers. */
  meDelayMs: number;
  close(): Promise<void>;
}

/** The API as Web's server sees it: `/api/me` answers the signed-in user; everything else 404. */
export async function startStubApi(): Promise<StubApi> {
  const state = { meDelayMs: 0 };
  const server: Server = createServer((request, response) => {
    if (request.url !== '/api/me') {
      response.writeHead(404).end();
      return;
    }
    setTimeout(() => {
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify(USER));
    }, state.meDelayMs);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    get meDelayMs() {
      return state.meDelayMs;
    },
    set meDelayMs(value: number) {
      state.meDelayMs = value;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
