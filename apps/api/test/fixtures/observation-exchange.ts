// One request and its response as Node makes them, over a socket that is never connected: what is
// written is dropped, and destroying the socket is the client leaving.
import { once } from 'node:events';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';

export type ExchangeInput = Readonly<{
  method?: string;
  url?: string;
  headers?: IncomingMessage['headers'];
  /** The path of the route the framework matched. */
  route?: unknown;
}>;

export function exchange({
  method = 'GET',
  url = '/',
  headers = {},
  route,
}: ExchangeInput = {}) {
  const socket = new Socket();
  socket._write = (_chunk, _encoding, done) => {
    done();
  };
  socket._writev = (_chunks, done) => {
    done();
  };
  const request = new IncomingMessage(socket);
  Object.assign(request, { method, url, headers });
  if (route !== undefined) {
    Object.assign(request, { route: { path: route } });
  }
  const response = new ServerResponse(request);
  response.assignSocket(socket);
  return {
    request,
    response,
    /** Ends the response and waits until all of it has left. */
    complete: async (body?: string): Promise<void> => {
      const finished = once(response, 'finish');
      response.end(body);
      await finished;
    },
    /** The connection closes, whether or not the response finished. */
    disconnect: async (): Promise<void> => {
      const closed = once(response, 'close');
      socket.destroy();
      await closed;
    },
  };
}
