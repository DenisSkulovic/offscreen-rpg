import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clearanceOf,
  type ClearanceFacts,
} from '../../src/composition/clearance.js';
import type { IncidentRow } from '../../src/db/queries.js';
import { dispositionOf, incidentUnresolved } from '../../src/operations.js';

const incident = (over: Partial<IncidentRow> = {}): IncidentRow => ({
  attemptId: 'a',
  observationId: 'o',
  kind: 'hold',
  holdLaneRevision: 5n,
  acknowledged: false,
  ...over,
});

const base = (over: Partial<ClearanceFacts> = {}): ClearanceFacts => ({
  closedToNew: true,
  attemptStates: ['settled'],
  incidents: [],
  lane: { lastResumeRevision: 0n },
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
    clearanceOf(base({ incidents: [incident()] })),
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
    incidents: [incident()],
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
      incidents: [],
    }),
    blocked('pending_nonzero'),
  );
});

test('an acknowledged incident stays open until the lane resumes past its hold revision', () => {
  const acked = incident({ acknowledged: true, holdLaneRevision: 5n });
  for (const [resume, open] of [
    [0n, true],
    [4n, true],
    [5n, true],
    [6n, false],
  ] as const) {
    const result = clearanceOf(
      base({ incidents: [acked], lane: { lastResumeRevision: resume } }),
    );
    assert.deepEqual(
      result,
      open ? blocked('open_incident') : { status: 'cleared' },
      `resume ${resume}`,
    );
  }
});

test('clearance and inspection agree on every incident row', () => {
  for (const acknowledged of [false, true]) {
    for (const resume of [0n, 5n, 6n]) {
      const row = incident({ acknowledged, holdLaneRevision: 5n });
      const lane = { lastResumeRevision: resume };
      const unresolved = incidentUnresolved(row, lane);
      const inspected = dispositionOf({
        state: 'settled',
        conflict: false,
        unresolvedIncident: unresolved,
      });
      const cleared =
        clearanceOf(base({ incidents: [row], lane })).status === 'cleared';
      assert.equal(
        cleared,
        inspected === 'settled',
        `${acknowledged}/${resume}`,
      );
    }
  }
});
