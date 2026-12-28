// The real HTTP stack without a network: Node serves HTTP on any duplex stream, so the parser,
// Express and Nest run unchanged over a pair in memory, and nothing listens.
import {
  Agent,
  createServer,
  request as httpRequest,
  type RequestOptions,
  type Server,
} from 'node:http';
import { duplexPair, Readable, type Duplex } from 'node:stream';
import type { INestApplication } from '@nestjs/common';
import type { Express } from 'express';
import { z } from 'zod';

/** One connection to `server`, as from a local client. */
function connection(server: Server): Duplex {
  const [client, remote] = duplexPair();
  // What Node's client, Nest and the API call on a socket and a stream does not have.
  for (const side of [client, remote]) {
    const none = () => side;
    Object.assign(side, {
      remoteAddress: '127.0.0.1',
      setKeepAlive: none,
      setNoDelay: none,
      setTimeout: none,
      ref: none,
      unref: none,
    });
  }
  // Either side leaving closes the other, as on a socket.
  client.once('close', () => remote.destroy());
  remote.once('close', () => client.destroy());
  server.emit('connection', remote);
  return client;
}

export type Client = Readonly<{
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  url: string;
}>;

type NestApp = INestApplication<Server>;

// Express has an `init` of its own, which would drop its routes.
const isNest = (app: NestApp | Express): app is NestApp =>
  'getHttpServer' in app;

/** Why the caller left, as the global `fetch` rejects. */
function reasonOf(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error(String(reason));
}

/** A client of a Nest app, which it initializes, or of an Express one. */
export async function inMemory(app: NestApp | Express): Promise<Client> {
  if (isNest(app)) {
    await app.init();
  }
  const server = isNest(app) ? app.getHttpServer() : createServer(app);
  const agent = new Agent({ keepAlive: true });
  agent.createConnection = () => connection(server);
  const request = (options: RequestOptions) =>
    httpRequest({ ...options, agent });

  /** As the global `fetch`; redirects are never followed. */
  const fetch: Client['fetch'] = async (url, { signal, ...init } = {}) => {
    const asked = new Request(url, init);
    const body = Buffer.from(await asked.arrayBuffer());
    const { pathname, search } = new URL(url);
    return new Promise((resolve, reject) => {
      const outgoing = request({
        method: asked.method,
        path: pathname + search,
        headers: Object.fromEntries(asked.headers),
      });
      let leave = (reason: Error): void => void outgoing.destroy(reason);
      signal?.addEventListener(
        'abort',
        () => {
          leave(reasonOf(signal));
        },
        { once: true },
      );
      outgoing.on('error', reject);
      outgoing.on('response', (incoming) => {
        leave = (reason) => void incoming.destroy(reason);
        const headers = new Headers();
        for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
          headers.append(
            incoming.rawHeaders[i] ?? '',
            incoming.rawHeaders[i + 1] ?? '',
          );
        }
        const status = incoming.statusCode ?? 0;
        // The statuses that the Fetch standard allows no body (`new Response` throws with one).
        const empty =
          asked.method === 'HEAD' || [204, 205, 304].includes(status);
        if (empty) {
          incoming.resume();
        }
        resolve(
          new Response(empty ? null : Readable.toWeb(incoming), {
            status,
            headers,
          }),
        );
      });
      outgoing.end(body.length > 0 ? body : undefined);
    });
  };
  return { fetch, url: 'http://localhost' };
}

const jsonObject = z.record(z.string(), z.unknown());

/** The JSON object a response carries. */
export async function bodyOf(
  response: Response,
): Promise<Record<string, unknown>> {
  return jsonObject.parse(await response.json());
}

/** Lets everything already due run: promises, stream events and immediates. */
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}
