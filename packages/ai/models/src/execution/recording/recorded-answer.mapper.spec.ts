import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { toRecordedAnswer, toRequestDigest } from './recorded-answer.mapper.js';

const BODY = 'data: {"id":"gen-1"}\n\ndata: [DONE]\n\n';
const EXCHANGE = {
  requestSha256: 'a'.repeat(64),
  supplier: 'openrouter',
  headers: new Headers({
    authorization: 'Bearer sk-planted-key',
    'set-cookie': 'account=acct-planted',
    'x-account': 'acct-planted',
    'x-generation-id': 'gen-header',
  }),
} as const;

function toBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

test('MOD-201 the digest of a request is the SHA-256 of its exact bytes', () => {
  const bytes = toBytes('{"max_tokens":5}');

  const digest = toRequestDigest(bytes);

  expect(digest).toBe(createHash('sha256').update(bytes).digest('hex'));
  expect(digest).not.toBe(toRequestDigest(toBytes('{ "max_tokens": 5 }')));
});

test('MOD-202 a recorded answer holds five things of the exchange and nothing else', () => {
  const answer = toRecordedAnswer(EXCHANGE, toBytes(BODY));

  expect(answer).toStrictEqual({
    format: 1,
    requestSha256: 'a'.repeat(64),
    supplier: 'openrouter',
    effectId: 'gen-header',
    body: BODY,
  });
});

test('MOD-202 without the header there is no effect id', () => {
  const exchange = { ...EXCHANGE, headers: new Headers() };

  const answer = toRecordedAnswer(exchange, toBytes(BODY));

  expect(answer).not.toHaveProperty('effectId');
});

test('MOD-202 the body is kept byte for byte, a byte order mark included', () => {
  const body = `\uFEFF${BODY}`;

  const answer = toRecordedAnswer(EXCHANGE, toBytes(body));

  expect(answer?.body).toBe(body);
});

test('MOD-203 a body that may not be recorded makes no recorded answer', () => {
  const body = 'data: {"error":{"message":"x"}}\n\n';

  expect(toRecordedAnswer(EXCHANGE, toBytes(body))).toBeUndefined();
});
