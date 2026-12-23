// One request to an HTTP server that listens nowhere: Node serves HTTP on any duplex stream, so
// the real parser and handler run over a pair in memory.
import { Agent, request, type Server } from 'node:http';
import { duplexPair } from 'node:stream';

/** The answer, or a rejection once the server ends the connection without one. */
export const exchange = (server: Server, path: string) =>
  new Promise<{ status: number | undefined; body: string }>(
    (resolve, reject) => {
      const [client, remote] = duplexPair();
      remote.once('close', () => client.destroy());
      server.emit('connection', remote);
      const agent = new Agent();
      agent.createConnection = () => client;
      request({ path, agent })
        .on('response', (response) => {
          let body = '';
          response.setEncoding('utf8');
          response.on('data', (chunk: string) => {
            body += chunk;
          });
          response.on('end', () => {
            resolve({ status: response.statusCode, body });
          });
        })
        .on('error', reject)
        .end();
    },
  );

export const status = async (server: Server, path: string) =>
  (await exchange(server, path)).status;
