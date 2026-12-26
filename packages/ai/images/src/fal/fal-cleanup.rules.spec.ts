import assert from 'node:assert/strict';
import { test } from 'vitest';
import { answered, lost } from '../../test/fixtures/sent.js';
import {
  readCancelResponse,
  readDisposeResponse,
} from './fal-cleanup.rules.js';

const unavailable = { kind: 'unavailable', reason: 'http_status' };

test('PIX-43 PIX-45 PIX-50 the provider answers map to cancelled, cancel_requested, finished, not_found and unavailable', () => {
  for (const [sent, expected] of [
    [answered(200, { status: 'OK' }), { kind: 'cancelled' }],
    [
      answered(202, { status: 'CANCELLATION_REQUESTED' }),
      { kind: 'cancel_requested' },
    ],
    [answered(400, { status: 'ALREADY_COMPLETED' }), { kind: 'finished' }],
    [answered(404, { status: 'NOT_FOUND' }), { kind: 'not_found' }],
    [answered(400, { detail: 'other' }), unavailable],
    [answered(400, 'not json'), unavailable],
    [answered(405, { detail: 'x' }), unavailable],
    [answered(500, { status: 'ALREADY_COMPLETED' }), unavailable],
    [answered(302), unavailable],
    [answered(201), unavailable],
    [lost, { kind: 'unavailable', reason: 'transport' }],
  ] as const) {
    assert.deepEqual(readCancelResponse(sent), expected);
  }
});

test('PIX-43 PIX-45 PIX-51 disposed only when every output file reports no exception; anything partial or unreadable is unavailable', () => {
  const results = (...exceptions: unknown[]) =>
    answered(200, {
      cdn_delete_results: exceptions.map((exception) => ({
        link: 'a',
        exception,
      })),
    });
  for (const [sent, expected] of [
    [results(), { kind: 'disposed' }],
    [results(null), { kind: 'disposed' }],
    [results(null, null), { kind: 'disposed' }],
    [
      answered(200, { cdn_delete_results: [{ link: 'a' }] }),
      { kind: 'disposed' },
    ],
    [results(null, 'denied'), unavailable],
    [results('denied', null), unavailable],
    [answered(200, {}), unavailable],
    [answered(200, 'not json'), unavailable],
    [answered(200, { cdn_delete_results: 'x' }), unavailable],
    [answered(200, { cdn_delete_results: [null] }), unavailable],
    [answered(202, { cdn_delete_results: [] }), unavailable],
    [answered(400, { detail: 'in progress' }), { kind: 'not_finished' }],
    [answered(404, { detail: 'x' }), { kind: 'not_found' }],
    [answered(403, { detail: 'x' }), unavailable],
    [answered(500, { detail: 'x' }), unavailable],
    [lost, { kind: 'unavailable', reason: 'transport' }],
  ] as const) {
    assert.deepEqual(readDisposeResponse(sent), expected);
  }
});

test('PIX-16 an outcome carries no provider body or credential', () => {
  const sent = answered(200, {
    cdn_delete_results: [{ exception: 'secret key-id:key-secret' }],
  });
  assert.deepEqual(readDisposeResponse(sent), unavailable);
});
