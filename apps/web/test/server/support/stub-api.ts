import { createServer, type Server } from 'node:http';
import { portOf } from './ports';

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
  /** The status `/api/me` answers with: 200 with the user, or this status with no body. */
  meStatus: number;
  /** The `traceparent` header of every request received, in order. */
  readonly traceparents: (string | undefined)[];
  close(): Promise<void>;
}

/** The API as Web's server sees it: `/api/me` answers the signed-in user; everything else 404. */
export async function startStubApi(): Promise<StubApi> {
  const state = { meDelayMs: 0, meStatus: 200 };
  const traceparents: (string | undefined)[] = [];
  const server: Server = createServer((request, response) => {
    // Node keeps only the first of a repeated `traceparent`, so it is never an array.
    const { traceparent } = request.headers;
    traceparents.push(
      Array.isArray(traceparent) ? traceparent[0] : traceparent,
    );
    if (request.url !== '/api/me') {
      response.writeHead(404).end();
      return;
    }
    setTimeout(() => {
      if (state.meStatus !== 200) {
        response.writeHead(state.meStatus).end();
        return;
      }
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify(USER));
    }, state.meDelayMs);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: portOf(server),
    get meDelayMs() {
      return state.meDelayMs;
    },
    set meDelayMs(value: number) {
      state.meDelayMs = value;
    },
    get meStatus() {
      return state.meStatus;
    },
    set meStatus(value: number) {
      state.meStatus = value;
    },
    traceparents,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
