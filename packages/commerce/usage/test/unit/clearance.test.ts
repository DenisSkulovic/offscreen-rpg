import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clearanceOf,
  type ClearanceFacts,
} from '../../src/composition/clearance.js';

const base = (over: Partial<ClearanceFacts> = {}): ClearanceFacts => ({
  closedToNew: true,
  attemptStates: ['settled'],
  unresolvedIncident: false,
  pendingMicrousd: 0n,
  ...over,
});

const blocked = (reason: string) => ({ status: 'blocked', reason });

test('cleared: closed, settled, no incident, nothing pending', () => {
  assert.deepEqual(clearanceOf(base()), { status: 'cleared' });
  assert.deepEqual(clearanceOf(base({ attemptStates: [] })), {
    status: 'cleared',
  });
  assert.deepEqual(
    clearanceOf(base({ attemptStates: ['released', 'settled'] })),
    {
      status: 'cleared',
    },
  );
});

test('one blocked case per reason', () => {
  assert.deepEqual(
    clearanceOf(base({ closedToNew: false })),
    blocked('operation_open'),
  );
  for (const state of ['reserved', 'dispatch_committed', 'uncertain']) {
    assert.deepEqual(
      clearanceOf(base({ attemptStates: ['settled', state] })),
      blocked('attempt_in_flight'),
      state,
    );
  }
  assert.deepEqual(
    clearanceOf(base({ unresolvedIncident: true })),
    blocked('open_incident'),
  );
  assert.deepEqual(
    clearanceOf(base({ pendingMicrousd: 1n })),
    blocked('pending_nonzero'),
  );
});

test('reasons are ordered: open first, then in flight, incident, pending', () => {
  const all = base({
    closedToNew: false,
    attemptStates: ['reserved'],
    unresolvedIncident: true,
    pendingMicrousd: 9n,
  });
  assert.deepEqual(clearanceOf(all), blocked('operation_open'));
  assert.deepEqual(
    clearanceOf({ ...all, closedToNew: true }),
    blocked('attempt_in_flight'),
  );
  assert.deepEqual(
    clearanceOf({ ...all, closedToNew: true, attemptStates: ['settled'] }),
    blocked('open_incident'),
  );
  assert.deepEqual(
    clearanceOf({
      ...all,
      closedToNew: true,
      attemptStates: ['settled'],
      unresolvedIncident: false,
    }),
    blocked('pending_nonzero'),
  );
});
