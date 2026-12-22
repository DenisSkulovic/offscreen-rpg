// Loaded before every unit test file (`test:run`): a unit test opens no socket, so one that
// tries fails at once. What needs a real listener, process or server is in test/integration.
import { Server, Socket } from 'node:net';

const refuse = (what) => () => {
  throw new Error(`A unit test must not ${what}`);
};
Server.prototype.listen = refuse('listen on a port');
Socket.prototype.connect = refuse('open a connection');
