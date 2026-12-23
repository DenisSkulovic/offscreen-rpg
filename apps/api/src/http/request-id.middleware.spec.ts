import assert from 'node:assert/strict';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { test } from 'node:test';
import { assignRequestId } from './request-id.middleware.js';

function passed(headers: Record<string, string> = {}) {
  const request: IncomingMessage & { id?: unknown } = new IncomingMessage(
    new Socket(),
  );
  Object.assign(request.headers, headers);
  const response = new ServerResponse(request);
  const atNext: unknown[] = [];
  assignRequestId(request, response, () =>
    atNext.push([request.id, response.getHeader('X-Request-Id')]),
  );
  return { request, response, atNext };
}

test('API-47 each request gets its own generated id, set before the next step and returned as X-Request-Id', () => {
  const first = passed();
  const second = passed();
  const id = first.request.id;
  assert.ok(typeof id === 'string');
  assert.match(
    id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  );
  assert.deepEqual(first.atNext, [[id, id]]);
  assert.notEqual(second.request.id, id);
});

test("API-47 a caller's X-Request-Id is never used", () => {
  const supplied = '11111111-1111-4111-8111-111111111111';
  const { request, response } = passed({ 'x-request-id': supplied });
  assert.notEqual(request.id, supplied);
  assert.equal(response.getHeader('X-Request-Id'), request.id);
});
