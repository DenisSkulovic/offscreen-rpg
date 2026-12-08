// Temporal's remote codec protocol, decode only, so a developer's own Temporal UI can show
// the payloads of one checkout's namespace. It binds to loopback. Nothing is logged: every
// byte it handles is private.
//
// Who may decode: whoever opened the one-run login link, which only the process that started
// the server prints. Starting it takes the checkout's own private key file, so the link
// grants nothing its holder could not already read. The browser keeps it as a cookie, which
// the Temporal UI sends when "include cross-origin credentials" is on. Origin and CORS
// checks come on top of that and are not the authorization.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { Payload, PayloadCodec } from '@temporalio/common';
import { claimEncoding } from './claim-check.js';
import { encodingKey, metadataString } from './codec.js';

export const decodeLimits = {
  requestBytes: 4 * 1024 * 1024,
  payloads: 200,
  /** All object storage reads of one request together. */
  claimedBytes: 32 * 1024 * 1024,
  requestsAtOnce: 16,
} as const;

const COOKIE_SECONDS = 8 * 60 * 60;

export interface CodecServerOptions {
  /** The data converter's codecs, in encode order. */
  readonly codecs: readonly PayloadCodec[];
  /** The one namespace whose payloads are decoded. */
  readonly namespace: string;
  /** The Temporal UI's origin, exactly as the browser sends it. */
  readonly uiOrigin: string;
}

export interface CodecServer {
  readonly server: Server;
  /** The path and query that sign a browser in, for this process only. */
  readonly loginPath: string;
}

class Refusal extends Error {
  constructor(readonly status: number) {
    super(`refused ${status}`);
  }
}

const digest = (text: string) => createHash('sha256').update(text).digest();

export function createCodecServer(options: CodecServerOptions): CodecServer {
  const { codecs, namespace, uiOrigin } = options;
  const token = randomBytes(32).toString('base64url');
  const cookie = `offscreen_codec_${namespace.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  const isToken = (given: string) =>
    timingSafeEqual(digest(given), digest(token));
  let busy = 0;

  const signedIn = (request: IncomingMessage): boolean =>
    (request.headers.cookie ?? '').split(';').some((pair) => {
      const [name, value] = pair.trim().split('=');
      return name === cookie && value !== undefined && isToken(value);
    });

  async function handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const address = server.address();
    const port = typeof address === 'object' ? address?.port : undefined;
    // A page that reaches loopback through its own host name is refused.
    if (request.headers.host !== `127.0.0.1:${port}`) throw new Refusal(403);
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');

    if (url.pathname === '/login' && request.method === 'GET') {
      if (!isToken(url.searchParams.get('token') ?? '')) throw new Refusal(401);
      response.writeHead(200, {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        'set-cookie': `${cookie}=${token}; HttpOnly; SameSite=Strict; Path=/decode; Max-Age=${COOKIE_SECONDS}`,
      });
      response.end(
        'This browser may now decode payloads. Return to the Temporal UI.\n',
      );
      return;
    }
    if (url.pathname !== '/decode') throw new Refusal(404);
    if (request.headers.origin !== uiOrigin) throw new Refusal(403);
    response.setHeader('access-control-allow-origin', uiOrigin);
    response.setHeader('access-control-allow-credentials', 'true');
    response.setHeader('vary', 'origin');
    // A preflight carries no cookie and gets no data.
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'access-control-allow-methods': 'POST',
        'access-control-allow-headers':
          'content-type,x-namespace,authorization-extras,caller-type',
        'access-control-max-age': '600',
      });
      response.end();
      return;
    }
    if (request.method !== 'POST') throw new Refusal(405);
    if (!signedIn(request)) throw new Refusal(401);
    if (request.headers['x-namespace'] !== namespace) throw new Refusal(403);
    if (!request.headers['content-type']?.startsWith('application/json'))
      throw new Refusal(415);
    if (busy >= decodeLimits.requestsAtOnce) throw new Refusal(429);
    busy += 1;
    try {
      let payloads = parsePayloads(await readBody(request));
      for (const codec of [...codecs].reverse())
        payloads = await codec.decode(payloads);
      const body = JSON.stringify({ payloads: payloads.map(toJson) });
      response.writeHead(200, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      });
      response.end(body);
    } finally {
      busy -= 1;
    }
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      // A failed decode says nothing about why: the reason can quote the payload.
      const status = error instanceof Refusal ? error.status : 400;
      if (response.headersSent) return void response.destroy();
      response.writeHead(status, { connection: 'close' });
      response.end();
    });
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  return { server, loginPath: `/login?token=${token}` };
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > decodeLimits.requestBytes) throw new Refusal(413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const record = (value: unknown): Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Refusal(400);
  return value as Record<string, unknown>;
};

const bytes = (value: unknown): Buffer => {
  if (typeof value !== 'string') throw new Refusal(400);
  return Buffer.from(value, 'base64');
};

/** The protocol's `{ payloads: [{ metadata, data }] }`, with base64 values. */
function parsePayloads(body: string): Payload[] {
  const given = record(JSON.parse(body)).payloads;
  if (!Array.isArray(given)) throw new Refusal(400);
  if (given.length > decodeLimits.payloads) throw new Refusal(413);
  let claimed = 0;
  return given.map((entry) => {
    const { metadata, data } = record(entry);
    const payload: Payload = {
      metadata: Object.fromEntries(
        Object.entries(record(metadata ?? {})).map(([key, value]) => [
          key,
          bytes(value),
        ]),
      ),
      ...(data !== undefined && { data: bytes(data) }),
    };
    if (metadataString(payload, encodingKey) === claimEncoding) {
      claimed += claimSize(payload);
      if (claimed > decodeLimits.claimedBytes) throw new Refusal(413);
    }
    return payload;
  });
}

/** The size a claim says it will read. The claim codec checks the rest. */
function claimSize(payload: Payload): number {
  const { size } = record(
    JSON.parse(Buffer.from(payload.data ?? []).toString('utf8')),
  );
  if (typeof size !== 'number' || !(size > 0)) throw new Refusal(400);
  return size;
}

const toJson = ({ metadata, data }: Payload) => ({
  metadata: Object.fromEntries(
    Object.entries(metadata ?? {}).map(([key, value]) => [
      key,
      Buffer.from(value).toString('base64'),
    ]),
  ),
  ...(data && { data: Buffer.from(data).toString('base64') }),
});
