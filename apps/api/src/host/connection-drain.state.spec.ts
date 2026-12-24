// Real Node server, sockets and responses that are never listened on or connected.
import assert from 'node:assert/strict';
import {
  createServer,
  IncomingMessage,
  ServerResponse,
  type Server,
} from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { Socket } from 'node:net';
import { test, vi } from 'vitest';
import { ConnectionDrain } from './connection-drain.state.js';

/** A watched server; `closed` holds the callbacks the real close was given. */
function watched(server: Server = createServer()) {
  const closed: unknown[] = [];
  vi.spyOn(server, 'close').mockImplementation((callback: unknown) => {
    closed.push(callback);
    return server;
  });
  new ConnectionDrain(server).watch();
  return { server, closed };
}

/** A socket whose `end` is only recorded. */
function connection() {
  const socket = new Socket();
  const state = { ended: false, destroyed: false };
  vi.spyOn(socket, 'end').mockImplementation((...args: unknown[]) => {
    state.ended = true;
    const flushed = args.at(-1);
    if (typeof flushed === 'function') {
      Reflect.apply(flushed, socket, []);
    }
    return socket;
  });
  vi.spyOn(socket, 'destroy').mockImplementation(() => {
    state.destroyed = true;
    return socket;
  });
  return { socket, state };
}

function request(server: Server, socket: Socket) {
  const message = new IncomingMessage(socket);
  const response = new ServerResponse(message);
  server.emit('request', message, response);
  return response;
}

test('API-58 a drain closes an idle connection at once and a busy one after its last response', () => {
  const { server, closed } = watched();
  const [idle, busy] = [connection(), connection()];
  server.emit('connection', idle.socket);
  server.emit('connection', busy.socket);
  const response = request(server, busy.socket);
  assert.deepEqual([idle.state.ended, busy.state.ended], [false, false]);
  const done = () => undefined;
  server.close(done);
  assert.deepEqual(closed, [done]);
  assert.deepEqual([idle.state.ended, busy.state.ended], [true, false]);
  assert.equal(response.getHeader('connection'), 'close');
  response.emit('close');
  assert.equal(busy.state.ended, true);
  // Flushed, then dropped, without waiting for a client that keeps its side open.
  assert.equal(busy.state.destroyed, true);
});

test('API-58 only the last response in flight tells its client to close, and none whose headers left', () => {
  const { server } = watched();
  const [pipelined, streaming] = [connection(), connection()];
  server.emit('connection', pipelined.socket);
  server.emit('connection', streaming.socket);
  const first = request(server, pipelined.socket);
  const last = request(server, pipelined.socket);
  const sent = request(server, streaming.socket);
  vi.spyOn(sent, 'headersSent', 'get').mockImplementation(() => true);
  server.close();
  assert.equal(first.getHeader('connection'), undefined);
  assert.equal(last.getHeader('connection'), 'close');
  assert.equal(sent.getHeader('connection'), undefined);
  first.emit('close');
  assert.equal(pipelined.state.ended, false);
  last.emit('close');
  assert.equal(pipelined.state.ended, true);
});

test('API-58 a connection that is gone, or was never seen, is left alone by the drain', () => {
  const { server } = watched();
  const gone = connection();
  server.emit('connection', gone.socket);
  gone.socket.emit('close');
  const unseen = connection();
  const response = request(server, unseen.socket);
  server.close();
  response.emit('close');
  assert.deepEqual([gone.state.ended, unseen.state.ended], [false, false]);
});

test('API-58 a connection made after the drain began is closed at once', () => {
  const { server } = watched();
  server.close();
  const late = connection();
  server.emit('connection', late.socket);
  assert.equal(late.state.ended, true);
});

test('API-65 over TLS the encrypted connection is the one tracked', () => {
  const { server } = watched(createTlsServer());
  const tls = connection();
  server.emit('secureConnection', tls.socket);
  server.close();
  assert.equal(tls.state.ended, true);
});
