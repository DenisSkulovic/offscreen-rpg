import { createServer, type Server } from 'node:http';
import { portOf } from './ports';

export const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
export const USER = {
  id: 'u1',
  name: 'Ada',
  email: 'ada@example.com',
  ownerTag: OWNER_TAG,
  accountTag: `v1.account.${'b'.repeat(64)}`,
};

/** What the API tells an operator it admits. */
const OPERATOR = {
  environment: 'offscreen-0123456789abcdef',
  actions: ['control.enter'],
};

export interface StubApi {
  readonly port: number;
  /** Keeps `/api/me` from answering until the returned function is called. */
  holdMe(): () => void;
  /** The status `/api/me` answers with: 200 with the user, or this status with no body. */
  meStatus: number;
  /** The status `/api/admin/me` answers with: 200 with the operator, or this status with no body. */
  adminStatus: number;
  /** The `traceparent` header of every request received, in order. */
  readonly traceparents: (string | undefined)[];
  close(): Promise<void>;
}

/** The API as Web's server sees it: the two session reads answer as set; everything else 404. */
export async function startStubApi(): Promise<StubApi> {
  const state = { meStatus: 200, adminStatus: 404 };
  /** The answers kept back while `/api/me` is held. */
  let held: (() => void)[] | undefined;
  const traceparents: (string | undefined)[] = [];
  const server: Server = createServer((request, response) => {
    // Node keeps only the first of a repeated `traceparent`, so it is never an array.
    const { traceparent } = request.headers;
    traceparents.push(
      Array.isArray(traceparent) ? traceparent[0] : traceparent,
    );
    if (request.url === '/api/admin/me' && state.adminStatus === 200) {
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify(OPERATOR));
      return;
    }
    if (request.url === '/api/admin/me') {
      response.writeHead(state.adminStatus).end();
      return;
    }
    if (request.url !== '/api/me') {
      response.writeHead(404).end();
      return;
    }
    const answer = () => {
      if (state.meStatus !== 200) {
        response.writeHead(state.meStatus).end();
        return;
      }
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify(USER));
    };
    if (held) {
      held.push(answer);
    } else {
      answer();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: portOf(server),
    holdMe() {
      held = [];
      return () => {
        const answers = held ?? [];
        held = undefined;
        for (const answer of answers) {
          answer();
        }
      };
    },
    get meStatus() {
      return state.meStatus;
    },
    set meStatus(value: number) {
      state.meStatus = value;
    },
    get adminStatus() {
      return state.adminStatus;
    },
    set adminStatus(value: number) {
      state.adminStatus = value;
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
