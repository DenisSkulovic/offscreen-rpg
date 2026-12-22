// One request to an HTTP server that listens nowhere: Node serves HTTP on any duplex stream, so
// the real parser and handler run over a pair in memory.
import { Agent, request } from 'node:http';
import { duplexPair } from 'node:stream';

/** Resolves to the status, or rejects once the server ends the connection without one. */
export const status = (server, path) =>
  new Promise((resolve, reject) => {
    const [client, remote] = duplexPair();
    remote.once('close', () => client.destroy());
    server.emit('connection', remote);
    const agent = new Agent();
    agent.createConnection = () => client;
    request({ path, agent })
      .on('response', (response) => {
        response.resume();
        resolve(response.statusCode);
      })
      .on('error', reject)
      .end();
  });
