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
import { test, type TestContext } from 'node:test';
import { ConnectionDrain } from './connection-drain.state.js';

/** A watched server; `closed` holds the callbacks the real close was given. */
function watched(t: TestContext, server: Server = createServer()) {
  const closed: unknown[] = [];
  t.mock.method(server, 'close', (callback: unknown) => {
    closed.push(callback);
    return server;
  });
  new ConnectionDrain(server).watch();
  return { server, closed };
}

/** A socket whose `end` is only recorded. */
function connection(t: TestContext) {
  const socket = new Socket();
  const state = { ended: false, destroyed: false };
  t.mock.method(socket, 'end', (flushed?: () => void) => {
    state.ended = true;
    flushed?.();
    return socket;
  });
  t.mock.method(socket, 'destroy', () => {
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

test('API-58 a drain closes an idle connection at once and a busy one after its last response', (t) => {
  const { server, closed } = watched(t);
  const [idle, busy] = [connection(t), connection(t)];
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

test('API-58 only the last response in flight tells its client to close, and none whose headers left', (t) => {
  const { server } = watched(t);
  const [pipelined, streaming] = [connection(t), connection(t)];
  server.emit('connection', pipelined.socket);
  server.emit('connection', streaming.socket);
  const first = request(server, pipelined.socket);
  const last = request(server, pipelined.socket);
  const sent = request(server, streaming.socket);
  t.mock.getter(sent, 'headersSent', () => true);
  server.close();
  assert.equal(first.getHeader('connection'), undefined);
  assert.equal(last.getHeader('connection'), 'close');
  assert.equal(sent.getHeader('connection'), undefined);
  first.emit('close');
  assert.equal(pipelined.state.ended, false);
  last.emit('close');
  assert.equal(pipelined.state.ended, true);
});

test('API-58 a connection that is gone, or was never seen, is left alone by the drain', (t) => {
  const { server } = watched(t);
  const gone = connection(t);
  server.emit('connection', gone.socket);
  gone.socket.emit('close');
  const unseen = connection(t);
  const response = request(server, unseen.socket);
  server.close();
  response.emit('close');
  assert.deepEqual([gone.state.ended, unseen.state.ended], [false, false]);
});

test('API-58 a connection made after the drain began is closed at once', (t) => {
  const { server } = watched(t);
  server.close();
  const late = connection(t);
  server.emit('connection', late.socket);
  assert.equal(late.state.ended, true);
});

test('API-65 over TLS the encrypted connection is the one tracked', (t) => {
  const { server } = watched(t, createTlsServer());
  const tls = connection(t);
  server.emit('secureConnection', tls.socket);
  server.close();
  assert.equal(tls.state.ended, true);
});
