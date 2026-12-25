import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  findEffectId,
  findPinRefusal,
  requireTransportConfig,
  toEndpointUrl,
} from './transport.rules.js';

const good = {
  kind: 'live',
  baseURL: 'https://provider.invalid/api/v1',
  endpointPath: '/chat/completions',
  maxRequestBytes: 1,
  maxResponseBytes: 1,
  effectIdHeaders: ['x-generation-id'],
};
const check = (over: object) => () => {
  requireTransportConfig({ ...good, ...over });
};

test('MOD-1: a live or scripted transport over HTTP(S) with positive safe bounds is accepted', () => {
  for (const over of [
    {},
    { kind: 'scripted' },
    { baseURL: 'http://localhost:1' },
    { maxRequestBytes: Number.MAX_SAFE_INTEGER },
    { effectIdHeaders: [] },
  ]) {
    assert.doesNotThrow(check(over));
  }
});

test('MOD-1: an unknown kind, base URL, endpoint, bound or header list is refused', () => {
  const bounds = [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '1', undefined];
  for (const over of [
    { kind: 'mock' },
    { baseURL: 'file:///x' },
    { baseURL: 'ws://x' },
    { baseURL: 'not a url' },
    { endpointPath: '/other' },
    { effectIdHeaders: 'x-generation-id' },
    ...bounds.map((maxRequestBytes) => ({ maxRequestBytes })),
    ...bounds.map((maxResponseBytes) => ({ maxResponseBytes })),
  ]) {
    assert.throws(check(over), TypeError, JSON.stringify(over));
  }
});

test('MOD-2: the endpoint is the base without its trailing slashes and the path', () => {
  for (const base of ['https://a/v1', 'https://a/v1/', 'https://a/v1//']) {
    assert.equal(
      toEndpointUrl(base, '/chat/completions'),
      'https://a/v1/chat/completions',
    );
  }
});

test('MOD-2: only a POST to exactly the endpoint may be sent', () => {
  const url = 'https://a/v1/chat/completions';
  assert.equal(findPinRefusal({ url, method: 'POST' }, url), undefined);
  assert.equal(
    findPinRefusal({ url: `${url}?x=1`, method: 'POST' }, url),
    'url',
  );
  assert.equal(findPinRefusal({ url: `${url}/`, method: 'POST' }, url), 'url');
  assert.equal(findPinRefusal({ url, method: 'PUT' }, url), 'method');
  assert.equal(findPinRefusal({ url, method: 'GET' }, url), 'method');
});

test('MOD-20 MOD-60: the effect id is the first configured header that carries one, trimmed', () => {
  const headers = new Headers({
    'x-generation-id': '  ',
    'x-request-id': ' gen-1 ',
    'x-other': 'gen-2',
  });
  assert.equal(
    findEffectId(headers, ['x-generation-id', 'X-Request-Id', 'x-other']),
    'gen-1',
  );
  assert.equal(findEffectId(headers, ['x-other', 'x-request-id']), 'gen-2');
  assert.equal(findEffectId(headers, ['x-generation-id']), undefined);
  assert.equal(findEffectId(headers, []), undefined);
});
