import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import {
  findEffectId,
  findPinRefusal,
  requireSupplier,
  requireTransportKind,
  toEndpointUrl,
  toWireDigest,
} from './transport.rules.js';

const ENDPOINT = 'https://a/v1/chat/completions';

test.each([{ kind: 'live' }, { kind: 'scripted' }])(
  'MOD-1 the transport kind $kind is accepted',
  ({ kind }) => {
    expect(() => {
      requireTransportKind(kind);
    }).not.toThrow();
  },
);

test('MOD-1 an unknown transport kind is refused', () => {
  expect(() => {
    requireTransportKind('mock');
  }).toThrow(new TypeError('unknown transport kind'));
});

test('MOD-181 settings that name the supplier of their transport are accepted', () => {
  expect(() => {
    requireSupplier('openrouter', 'openrouter');
  }).not.toThrow();
});

test.each([
  { named: 'openrouter', billed: 'scripted' },
  { named: 'scripted', billed: 'openrouter' },
])(
  'MOD-181 settings that name $named over a transport that bills through $billed are refused',
  ({ named, billed }) => {
    expect(() => {
      requireSupplier(named, billed);
    }).toThrow(
      new TypeError(
        `the model names supplier ${named}, which its transport does not bill through`,
      ),
    );
  },
);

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
  { headers: { 'X-Generation-Id': ' gen-1 ' }, id: 'gen-1' },
  { headers: { 'x-generation-id': '  ' }, id: undefined },
  { headers: { 'x-request-id': 'other' }, id: undefined },
])('MOD-60 the effect id of the headers $headers is $id', ({ headers, id }) => {
  const found = findEffectId(new Headers(Object.entries(headers)));

  expect(found).toBe(id);
});

test('MOD-89 MOD-201 the digest of a request is the SHA-256 of its exact bytes', () => {
  const bytes = new TextEncoder().encode('{"max_tokens":5}');

  const digest = toWireDigest(bytes);

  expect(digest).toBe(createHash('sha256').update(bytes).digest('hex'));
  expect(digest).not.toBe(
    toWireDigest(new TextEncoder().encode('{ "max_tokens": 5 }')),
  );
});
