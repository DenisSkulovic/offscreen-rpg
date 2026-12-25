import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { StoryWork } from './rate-limit.guard.js';
import {
  acrossRoutes,
  addressOf,
  skipsAccountLimit,
  skipsAddressLimit,
  trackAccount,
  trackCaller,
  userIdOf,
} from './rate-limit.rules.js';

const start = (): void => undefined;
const read = (): void => undefined;
StoryWork()(Object, 'start', { value: start });

const contextOf = (handler: () => void, request: object) =>
  new ExecutionContextHost([request], Object, handler);
const SIGNED_IN = { user: { id: 'u1' }, ip: '10.0.0.1' };
const ANONYMOUS = { ip: '10.0.0.1' };

test('API-27 API-28 a signed-in request is counted by the account the session guard set', () => {
  assert.equal(userIdOf({ user: { id: 'u1' } }), 'u1');
});

test('API-28 a request without a verified account id has no account to count', () => {
  for (const request of [
    undefined,
    null,
    'request',
    {},
    { user: null },
    { user: 'u1' },
    { user: {} },
    { user: { id: 7 } },
  ]) {
    assert.equal(userIdOf(request), undefined, JSON.stringify(request));
  }
});

test('API-28 API-30 an address is counted by the client address, and requests whose socket is gone share one count', () => {
  assert.equal(addressOf({ ip: '10.0.0.1' }), 'address:10.0.0.1');
  assert.equal(addressOf({ ip: undefined }), 'address:gone');
  assert.equal(addressOf({}), 'address:gone');
});

test('API-85 every address of one IPv6 /64 network shares a count, in full or shortened spelling', () => {
  const network = addressOf({ ip: '2001:db8:1:2::1' });
  for (const ip of [
    '2001:db8:1:2::2',
    '2001:db8:1:2:ffff:ffff:ffff:ffff',
    '2001:0DB8:0001:0002:0000:0000:0000:0001',
    '2001:db8:1:2:3:4:192.0.2.1',
  ]) {
    assert.equal(addressOf({ ip }), network, ip);
  }
});

test('API-85 the interface a link-local address was reached through is no part of the count', () => {
  assert.equal(
    addressOf({ ip: 'fe80::1%eth0.100' }),
    addressOf({ ip: 'fe80::2%eth0.100' }),
  );
});

test('API-85 two IPv6 /64 networks never share a count', () => {
  const networks = [
    '2001:db8:1:2::1',
    '2001:db8:1:3::1',
    '2001:db8:1:8002::1',
    '2001:db8:2:2::1',
    '2001:db8::1',
    '::1',
  ].map((ip) => addressOf({ ip }));
  assert.equal(new Set(networks).size, networks.length, String(networks));
});

test('API-85 an IPv4-mapped IPv6 address counts as the IPv4 address it carries', () => {
  for (const ip of [
    '::ffff:192.0.2.1',
    '::FFFF:192.0.2.1',
    '::ffff:c000:201',
    '0:0:0:0:0:ffff:192.0.2.1',
  ]) {
    assert.equal(addressOf({ ip }), 'address:192.0.2.1', ip);
  }
});

test('API-85 an IPv4 client is counted by its whole address', () => {
  assert.equal(addressOf({ ip: '192.0.2.1' }), 'address:192.0.2.1');
  assert.equal(addressOf({ ip: '192.0.2.2' }), 'address:192.0.2.2');
});

test('API-27 the story-work count is one per throttler and tracker across all its routes', () => {
  const keyFor = (handler: () => void) =>
    acrossRoutes(
      new ExecutionContextHost([], Object, handler),
      'account:u1',
      'story-account',
    );
  assert.equal(
    keyFor(function start() {
      return;
    }),
    'story-account:account:u1',
  );
  assert.equal(
    keyFor(function choose() {
      return;
    }),
    'story-account:account:u1',
  );
});

test('API-27 API-28 every route counts a signed-in caller by account and any other by address', () => {
  assert.equal(trackCaller(SIGNED_IN), 'account:u1');
  assert.equal(trackCaller(ANONYMOUS), 'address:10.0.0.1');
});

test('API-27 story work counts by account only for a signed-in caller, and by address for every caller', () => {
  assert.equal(trackAccount(SIGNED_IN), 'account:u1');
  assert.equal(skipsAccountLimit(contextOf(start, SIGNED_IN)), false);
  assert.equal(skipsAccountLimit(contextOf(start, ANONYMOUS)), true);
  assert.equal(skipsAddressLimit(contextOf(start, ANONYMOUS)), false);
});

test('API-27 a route that starts no Storyteller work is outside both story-work limits', () => {
  assert.equal(skipsAccountLimit(contextOf(read, SIGNED_IN)), true);
  assert.equal(skipsAddressLimit(contextOf(read, SIGNED_IN)), true);
});
