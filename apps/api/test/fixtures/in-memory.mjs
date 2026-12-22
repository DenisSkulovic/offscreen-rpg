// The real HTTP stack without a network: Node serves HTTP on any duplex stream, so the parser,
// Express and Nest run unchanged over a pair in memory, and nothing listens.
import { Agent, createServer, request as httpRequest } from 'node:http';
import { duplexPair, Readable } from 'node:stream';

/** One connection to `server`, as from a local client. */
function connection(server) {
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

/** A client of a Nest app, which it initializes, or of an Express one. */
export async function inMemory(app) {
  // Express has an `init` of its own, which would drop its routes.
  const nest = app.getHttpServer !== undefined;
  if (nest) await app.init();
  const server = nest ? app.getHttpServer() : createServer(app);
  const agent = new Agent({ keepAlive: true });
  agent.createConnection = () => connection(server);
  const request = (options) => httpRequest({ ...options, agent });

  /** As the global `fetch`; redirects are never followed. */
  const fetch = async (url, { signal, ...init } = {}) => {
    const asked = new Request(url, init);
    const body = Buffer.from(await asked.arrayBuffer());
    const { pathname, search } = new URL(url);
    return new Promise((resolve, reject) => {
      const outgoing = request({
        method: asked.method,
        path: pathname + search,
        headers: Object.fromEntries(asked.headers),
      });
      let leave = () => outgoing.destroy(signal.reason);
      signal?.addEventListener('abort', () => leave(), { once: true });
      outgoing.on('error', reject);
      outgoing.on('response', (incoming) => {
        leave = () => incoming.destroy(signal.reason);
        const headers = new Headers();
        for (let i = 0; i < incoming.rawHeaders.length; i += 2)
          headers.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
        const empty = asked.method === 'HEAD' || incoming.statusCode === 204;
        if (empty) incoming.resume();
        resolve(
          new Response(empty ? null : Readable.toWeb(incoming), {
            status: incoming.statusCode,
            headers,
          }),
        );
      });
      outgoing.end(body.length > 0 ? body : undefined);
    });
  };
  return { fetch, request, url: 'http://localhost' };
}

/** Lets everything already due run: promises, stream events and immediates. */
export async function settle() {
  for (let turn = 0; turn < 20; turn += 1)
    await new Promise((resolve) => setImmediate(resolve));
}
