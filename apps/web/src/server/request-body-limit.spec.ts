// @vitest-environment node
import { channel } from 'node:diagnostics_channel';
import { EventEmitter } from 'node:events';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { limitRequestBodies, refusalOfBody } from './request-body-limit';

beforeAll(limitRequestBodies);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** A request with a body of four bytes, as a server hands it on once its headers have arrived. */
function receive(): IncomingMessage {
  const server = new EventEmitter();
  const request = new IncomingMessage(new Socket());
  request.headers = { 'content-length': '4' };
  channel('http.server.request.start').publish({ server });
  server.emit('request', request, new ServerResponse(request));
  return request;
}

test('WEB-93 a body still on its way at the deadline loses its connection, not before', () => {
  const request = receive();
  vi.advanceTimersByTime(9_999);
  expect(request.socket.destroyed).toBe(false);
  vi.advanceTimersByTime(1);
  expect(request.socket.destroyed).toBe(true);
});

test('WEB-93 a body that arrived whole keeps its connection, however long the answer takes', () => {
  const request = receive();
  request.complete = true;
  vi.advanceTimersByTime(60_000);
  expect(request.socket.destroyed).toBe(false);
});

test('WEB-93 nothing is kept of a request that is over', () => {
  const request = receive();
  expect(vi.getTimerCount()).toBe(1);
  request.emit('close');
  expect(vi.getTimerCount()).toBe(0);
});

test.each([
  { headers: {}, status: undefined },
  { headers: { 'content-length': '0' }, status: undefined },
  { headers: { 'content-length': '4096' }, status: undefined },
  { headers: { 'content-length': '4097' }, status: 413 },
  { headers: { 'transfer-encoding': 'chunked' }, status: 411 },
])('WEB-90 a request with $headers is refused with $status', (given) => {
  expect(refusalOfBody(given.headers)).toBe(given.status);
});
