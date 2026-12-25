import { expect, test } from 'vitest';
import {
  findEffectId,
  findPinRefusal,
  requireTransportConfig,
  toEndpointUrl,
} from './transport.rules.js';

const ENDPOINT = 'https://a/v1/chat/completions';
const CONFIG = {
  kind: 'live',
  baseURL: 'https://provider.invalid/api/v1',
  endpointPath: '/chat/completions',
  maxRequestBytes: 1,
  maxResponseBytes: 1,
  effectIdHeaders: ['x-generation-id'],
};
const INVALID = new TypeError('invalid transport config');

/** The check of a configuration as plain JavaScript may pass it. */
function checkConfig(changes: object): () => void {
  return () => {
    requireTransportConfig({ ...CONFIG, ...changes });
  };
}

test.each([
  { changes: { kind: 'live' } },
  { changes: { kind: 'scripted' } },
  { changes: { baseURL: 'http://localhost:1' } },
  { changes: { maxRequestBytes: Number.MAX_SAFE_INTEGER } },
  { changes: { effectIdHeaders: [] } },
])(
  'MOD-1 MOD-142 MOD-144 MOD-145 a configuration with $changes is accepted',
  ({ changes }) => {
    const check = checkConfig(changes);

    expect(check).not.toThrow();
  },
);

test('MOD-1 an unknown transport kind is refused', () => {
  const check = checkConfig({ kind: 'mock' });

  expect(check).toThrow(new TypeError('unknown transport kind'));
});

test.each([{ baseURL: 'file:///x' }, { baseURL: 'ws://x' }])(
  'MOD-142 the base URL $baseURL, which is not HTTP, is refused',
  ({ baseURL }) => {
    const check = checkConfig({ baseURL });

    expect(check).toThrow(new TypeError('invalid transport baseURL'));
  },
);

test('MOD-142 a base URL that is no URL is refused', () => {
  const check = checkConfig({ baseURL: 'not a url' });

  expect(check).toThrow(
    expect.objectContaining({ name: 'TypeError', code: 'ERR_INVALID_URL' }),
  );
});

test('MOD-143 another endpoint path is refused', () => {
  const check = checkConfig({ endpointPath: '/other' });

  expect(check).toThrow(INVALID);
});

test.each([
  { bound: 0 },
  { bound: -1 },
  { bound: 1.5 },
  { bound: Number.MAX_SAFE_INTEGER + 1 },
  { bound: '1' },
  { bound: undefined },
])('MOD-144 a request bound of $bound bytes is refused', ({ bound }) => {
  const check = checkConfig({ maxRequestBytes: bound });

  expect(check).toThrow(INVALID);
});

test.each([
  { bound: 0 },
  { bound: -1 },
  { bound: 1.5 },
  { bound: Number.MAX_SAFE_INTEGER + 1 },
  { bound: '1' },
  { bound: undefined },
])('MOD-144 a response bound of $bound bytes is refused', ({ bound }) => {
  const check = checkConfig({ maxResponseBytes: bound });

  expect(check).toThrow(INVALID);
});

test('MOD-145 effect-id header names that are no list are refused', () => {
  const check = checkConfig({ effectIdHeaders: 'x-generation-id' });

  expect(check).toThrow(INVALID);
});

test.each([
  { base: 'https://a/v1' },
  { base: 'https://a/v1/' },
  { base: 'https://a/v1//' },
])('MOD-2 the endpoint of the base $base has one slash', ({ base }) => {
  const url = toEndpointUrl(base, '/chat/completions');

  expect(url).toBe(ENDPOINT);
});

test('MOD-2 MOD-148 a POST to the endpoint may be sent', () => {
  const refusal = findPinRefusal({ url: ENDPOINT, method: 'POST' }, ENDPOINT);

  expect(refusal).toBeUndefined();
});

test.each([
  { url: `${ENDPOINT}?x=1` },
  { url: `${ENDPOINT}/` },
  { url: 'https://b/v1/chat/completions' },
])('MOD-2 a request to $url is refused for its URL', ({ url }) => {
  const refusal = findPinRefusal({ url, method: 'POST' }, ENDPOINT);

  expect(refusal).toBe('url');
});

test.each([{ method: 'PUT' }, { method: 'GET' }])(
  'MOD-148 a $method to the endpoint is refused for its method',
  ({ method }) => {
    const refusal = findPinRefusal({ url: ENDPOINT, method }, ENDPOINT);

    expect(refusal).toBe('method');
  },
);

test.each([
  { names: ['x-generation-id', 'X-Request-Id', 'x-other'], id: 'gen-1' },
  { names: ['x-other', 'x-request-id'], id: 'gen-2' },
  { names: ['x-generation-id'], id: undefined },
  { names: [], id: undefined },
])(
  'MOD-60 the effect id among the headers $names is $id, the first that is not blank',
  ({ names, id }) => {
    const headers = new Headers({
      'x-generation-id': '  ',
      'x-request-id': ' gen-1 ',
      'x-other': 'gen-2',
    });

    const found = findEffectId(headers, names);

    expect(found).toBe(id);
  },
);
