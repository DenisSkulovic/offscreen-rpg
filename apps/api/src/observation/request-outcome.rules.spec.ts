import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';
import { exchange } from '../../test/fixtures/observation-exchange.js';
import {
  isAborted,
  isListedRoute,
  knownMethod,
  knownRoute,
  requestSpanName,
  sentStatus,
} from './request-outcome.rules.js';

test('API-50 a route is listed only for the method it serves', () => {
  assert.equal(isListedRoute('GET', '/api/me'), true);
  assert.equal(isListedRoute('HEAD', '/api/me'), false);
  assert.equal(isListedRoute('POST', '/api/me'), false);
  assert.equal(isListedRoute('GET', '/api/SECRET'), false);
});

test('API-50 every route the API describes is a listed one', () => {
  const { paths } = z
    .looseObject({ paths: z.record(z.string(), z.looseObject({})) })
    .parse(JSON.parse(readFileSync('openapi.json', 'utf8')));
  const unlisted = Object.entries(paths).flatMap(([path, item]) => {
    const template = path.replaceAll(/\{(\w+)\}/g, ':$1');
    return Object.keys(item)
      .map((method) => method.toUpperCase())
      .filter((method) => !isListedRoute(method, template))
      .map((method) => `${method} ${template}`);
  });
  assert.deepEqual(unlisted, []);
});

test('API-50 the route is the matched listed template and never built from the URL', () => {
  const route = (method: string, path?: unknown) =>
    knownRoute(
      exchange({ method, url: '/api/stories/SECRET', route: path }).request,
    );
  assert.equal(route('GET', '/api/stories/:storyId'), '/api/stories/:storyId');
  // Nothing matched, a match that is not a template, one unlisted, one listed for another method.
  assert.equal(route('GET'), undefined);
  assert.equal(route('GET', /\/api\/me/), undefined);
  assert.equal(route('GET', '/api/stories/SECRET'), undefined);
  assert.equal(route('DELETE', '/api/stories/:storyId'), undefined);
});

test('API-48 API-49 a method outside the known ones is left to each signal to name', () => {
  const method = (name: string) =>
    knownMethod(exchange({ method: name }).request);
  assert.equal(method('PATCH'), 'PATCH');
  assert.equal(method('PROPFIND'), undefined);
});

test('API-51 a span is named by method and listed template, an unknown method as HTTP', () => {
  assert.equal(requestSpanName('GET'), 'GET');
  assert.equal(requestSpanName('GET', '/api/me'), 'GET /api/me');
  assert.equal(requestSpanName('_OTHER'), 'HTTP');
});

test('API-48 API-49 a response that never finished is aborted and has a status only once its headers left', async () => {
  const unsent = exchange();
  assert.equal(isAborted(unsent.response), true);
  assert.equal(sentStatus(unsent.response), undefined);
  unsent.response.statusCode = 500;
  await unsent.disconnect();
  assert.equal(sentStatus(unsent.response), undefined);

  const streaming = exchange();
  streaming.response.write('first');
  await streaming.disconnect();
  assert.equal(isAborted(streaming.response), true);
  assert.equal(sentStatus(streaming.response), 200);

  const done = exchange();
  await done.complete('ok');
  assert.equal(isAborted(done.response), false);
  assert.equal(sentStatus(done.response), 200);
});

test('API-49 a status outside HTTP is not reported', async () => {
  for (const [statusCode, expected] of [
    [100, 100],
    [599, 599],
    [99, undefined],
    [600, undefined],
    [200.5, undefined],
  ]) {
    const { response, complete } = exchange();
    await complete();
    response.statusCode = statusCode ?? 0;
    assert.equal(sentStatus(response), expected, String(statusCode));
  }
});
