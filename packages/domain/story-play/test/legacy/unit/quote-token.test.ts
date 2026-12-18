import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import {
  signQuote,
  verifyQuote,
  type QuoteKeyRing,
  type QuotePayload,
} from '../../../src/legacy/commands/quote-token.js';

const key = (byte: number) => Buffer.alloc(32, byte);
const OLD: QuoteKeyRing = { current: { kid: 'k1', key: key(1) }, previous: [] };
const ROTATED: QuoteKeyRing = {
  current: { kid: 'k2', key: key(2) },
  previous: [{ kid: 'k1', key: key(1), retiredAt: '2026-12-07T00:00:00Z' }],
};

const payload: QuotePayload = {
  v: 1,
  actorId: 'user-é',
  commandKey: '6f1c0f52-2b6e-4c1e-9a3a-1f6f0c1d2e3f',
  purpose: 'launch',
  selectionDigest: 'a'.repeat(64),
  phaseCaps: { initialization: '9223372036854775807', opening: '2' },
  priceDigest: 'b'.repeat(64),
  route: { routeId: 'writer', routeVersion: '1' },
  expiresAt: '2026-12-07T10:00:00.000Z',
};
const expected = {
  actorId: payload.actorId,
  commandKey: payload.commandKey,
  purpose: payload.purpose,
};

const parts = (token: string): [string, string, string] => {
  const [body, kid, mac, ...rest] = token.split('.');
  if (
    body === undefined ||
    kid === undefined ||
    mac === undefined ||
    rest.length > 0
  ) {
    throw new Error('not a three-part token');
  }
  return [body, kid, mac];
};
const flipFirst = (text: string) =>
  `${text.startsWith('A') ? 'B' : 'A'}${text.slice(1)}`;
/** A correctly signed token over arbitrary payload bytes. */
const forge = (body: string, kid = 'k1', secret = key(1)) =>
  `${body}.${kid}.${createHmac('sha256', secret)
    .update(`offscreen.story-play.quote.v1\n${body}.${kid}`)
    .digest('base64url')}`;
const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

test('a signed quote verifies and keeps decimal-string money', () => {
  const result = verifyQuote(OLD, signQuote(OLD, payload), expected);
  assert.deepEqual(result, { ok: true, payload });
});

test('a prepared launch is a signed zero-cost quote without price or route', () => {
  const prepared: QuotePayload = {
    ...payload,
    phaseCaps: { initialization: '0', opening: '0' },
    priceDigest: null,
    route: null,
  };
  assert.deepEqual(verifyQuote(OLD, signQuote(OLD, prepared), expected), {
    ok: true,
    payload: prepared,
  });
  for (const bad of [
    { ...prepared, priceDigest: payload.priceDigest },
    { ...prepared, route: payload.route },
    { ...prepared, phaseCaps: { initialization: '0', opening: '1' } },
    {
      ...prepared,
      purpose: 'decision' as const,
      phaseCaps: { continuation: '0' },
    },
    // A priced quote has no free phase.
    { ...payload, phaseCaps: { initialization: '0', opening: '0' } },
  ]) {
    assert.throws(() => signQuote(OLD, bad));
  }
});

test('a previous key verifies until it is removed; new quotes use the current key', () => {
  const token = signQuote(OLD, payload);
  assert.equal(verifyQuote(ROTATED, token, expected).ok, true);
  assert.equal(parts(signQuote(ROTATED, payload))[1], 'k2');
  assert.deepEqual(verifyQuote({ ...ROTATED, previous: [] }, token, expected), {
    ok: false,
  });
});

test('every altered, malformed or foreign token is refused without a reason', () => {
  const token = signQuote(OLD, payload);
  const [body, kid, mac] = parts(token);
  const refused = [
    `${flipFirst(body)}.${kid}.${mac}`,
    `${body}.${kid}.${flipFirst(mac)}`,
    `${body}.k9.${mac}`,
    `${body}.${kid}.${mac.slice(0, -4)}`,
    `${body}.${kid}.${mac}=`,
    `${body}.${kid}`,
    `${token}.extra`,
    '',
    'x'.repeat(5000),
    forge(Buffer.from('not json').toString('base64url')),
    // Signed, but not the canonical text, with an unknown member, or numeric money.
    forge(encode(payload)),
    forge(encode({ ...payload, extra: 1 })),
    forge(encode({ ...payload, phaseCaps: { initialization: 1, opening: 2 } })),
  ];
  for (const candidate of refused) {
    assert.deepEqual(
      verifyQuote(OLD, candidate, expected),
      { ok: false },
      candidate.slice(0, 60),
    );
  }
});

test('the actor, command key and purpose must be the expected ones', () => {
  const token = signQuote(OLD, payload);
  for (const other of [
    { ...expected, actorId: 'someone-else' },
    { ...expected, commandKey: 'another-key' },
    { ...expected, purpose: 'retry' as const },
  ]) {
    assert.deepEqual(verifyQuote(OLD, token, other), { ok: false });
  }
});

test('signing refuses a payload outside the contract and an unusable ring', () => {
  for (const bad of [
    { ...payload, phaseCaps: { initialization: '1' } },
    { ...payload, phaseCaps: { initialization: '0', opening: '1' } },
    {
      ...payload,
      phaseCaps: { initialization: '9223372036854775808', opening: '1' },
    },
    { ...payload, purpose: 'decision' as const },
  ]) {
    assert.throws(() => signQuote(OLD, bad));
  }
  for (const ring of [
    { current: { kid: 'k1', key: Buffer.alloc(31) }, previous: [] },
    { current: { kid: 'k.1', key: key(1) }, previous: [] },
    {
      current: OLD.current,
      previous: [{ ...OLD.current, retiredAt: '2026-12-07T00:00:00Z' }],
    },
  ]) {
    assert.throws(() => signQuote(ring, payload), /quote key ring/);
  }
});
