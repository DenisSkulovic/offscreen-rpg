import { describe, expect, it } from 'vitest';
import { queryKeys } from './query-keys';
import { makeStorySnapshot, fixtureIds } from '@/src/test/story-fixtures';
import { makeBoundOwner, playerRef } from '@/src/test/web-owner-fixture';
import { WebOwnerInactive, associateClientFence, createOwnerFence, releaseClientFence } from './web-owner';
import {
  assertResourceGate,
  captureResourceGate,
  getResourceGate,
  issueResourceRead,
  observeResourceRefusal,
  recordResourceRead,
  resourceKey,
  subscribeResourceGate,
  type ResourceRef,
} from './resource-read-authority';
import {
  allocateStorySnapshotEpoch,
  clearStorySnapshotEpochs,
  peekStorySnapshotEpoch,
  writeStorySnapshot,
} from './story-snapshot-write';

const viewerId = 'viewer-a';
const storyId = fixtureIds.storyId;
const key = queryKeys.storySnapshot(viewerId, storyId);

function ctx(owner: ReturnType<typeof makeBoundOwner>) {
  return {
    viewerId,
    storyId,
    capture: owner.capture,
    requestEpoch: allocateStorySnapshotEpoch(owner.queryClient, owner.capture),
  };
}

describe('writeStorySnapshot', () => {
  it('is the guarded Query write path and drops wrong-story high versions', () => {
    const owner = makeBoundOwner();
    writeStorySnapshot(owner.queryClient, ctx(owner), makeStorySnapshot({ viewVersion: 4, title: 'Current A' }));
    const intruder = makeStorySnapshot({
      id: '99999999-9999-4999-8999-999999999999',
      viewVersion: 50,
      title: 'Wrong story',
    });
    writeStorySnapshot(owner.queryClient, ctx(owner), intruder);
    expect(owner.queryClient.getQueryData(key)).toMatchObject({
      id: storyId,
      current: { content: { title: 'Current A' } },
    });
  });

  it('epoch ordering: a later-issued epoch wins; an older issued epoch applied late is rejected', () => {
    const owner = makeBoundOwner();
    const older = ctx(owner);
    const newer = ctx(owner);
    expect(newer.requestEpoch).toBe(older.requestEpoch + 1);
    writeStorySnapshot(owner.queryClient, newer, makeStorySnapshot({ viewVersion: 4, title: 'Newer' }));
    writeStorySnapshot(owner.queryClient, older, makeStorySnapshot({ viewVersion: 4, title: 'Older' }));
    expect(owner.queryClient.getQueryData(key)).toMatchObject({ current: { content: { title: 'Newer' } } });
    expect(peekStorySnapshotEpoch(owner.queryClient, viewerId, storyId)).toBe(newer.requestEpoch);
  });

  it('epochs are per client and monotonic across suspend/same-tag resume and epoch clearing', () => {
    const owner = makeBoundOwner();
    const first = allocateStorySnapshotEpoch(owner.queryClient, owner.capture);
    owner.fence.suspend();
    owner.fence.resumeSame(playerRef().tag);
    clearStorySnapshotEpochs(owner.queryClient);
    const second = allocateStorySnapshotEpoch(owner.queryClient, owner.fence.capture());
    expect(second).toBeGreaterThan(first);
    const other = makeBoundOwner(playerRef('c'));
    expect(allocateStorySnapshotEpoch(other.queryClient, other.capture)).toBe(1);
  });

  it('negative: stale same-tag activation cannot allocate or write', () => {
    const owner = makeBoundOwner();
    const epoch = allocateStorySnapshotEpoch(owner.queryClient, owner.capture);
    owner.fence.suspend();
    owner.fence.resumeSame(playerRef().tag);
    expect(() => allocateStorySnapshotEpoch(owner.queryClient, owner.capture)).toThrow(WebOwnerInactive);
    expect(() =>
      writeStorySnapshot(owner.queryClient, { viewerId, storyId, capture: owner.capture, requestEpoch: epoch }, makeStorySnapshot()),
    ).toThrow(WebOwnerInactive);
    expect(owner.queryClient.getQueryData(key)).toBeUndefined();
  });

  it('negative: wrong-client capture (same viewer, other owner) cannot allocate or write', () => {
    const a = makeBoundOwner(playerRef('a'));
    const b = makeBoundOwner(playerRef('b'));
    expect(() => allocateStorySnapshotEpoch(b.queryClient, a.capture)).toThrow(WebOwnerInactive);
    const epoch = allocateStorySnapshotEpoch(b.queryClient, b.capture);
    expect(() =>
      writeStorySnapshot(b.queryClient, { viewerId, storyId, capture: a.capture, requestEpoch: epoch }, makeStorySnapshot()),
    ).toThrow(WebOwnerInactive);
    expect(b.queryClient.getQueryData(key)).toBeUndefined();
  });

  it('negative: retired and suspended captures cannot write, even with an issued epoch', () => {
    const owner = makeBoundOwner();
    const c = ctx(owner);
    owner.fence.suspend();
    expect(() => writeStorySnapshot(owner.queryClient, c, makeStorySnapshot())).toThrow(WebOwnerInactive);
    owner.fence.retire();
    expect(() => writeStorySnapshot(owner.queryClient, c, makeStorySnapshot())).toThrow(WebOwnerInactive);
  });

  it('negative: an epoch this client never issued is refused (no completion-time allocation)', () => {
    const owner = makeBoundOwner();
    for (const requestEpoch of [0, 1, 99, 1.5, Number.NaN]) {
      expect(() =>
        writeStorySnapshot(owner.queryClient, { viewerId, storyId, capture: owner.capture, requestEpoch }, makeStorySnapshot()),
      ).toThrow(WebOwnerInactive);
    }
    expect(owner.queryClient.getQueryData(key)).toBeUndefined();
  });
});

const snapRef: ResourceRef = { viewerId, storyId, kind: 'snapshot' };
const histRef: ResourceRef = { viewerId, storyId, kind: 'history' };
const cpRef: ResourceRef = { viewerId, storyId, kind: 'checkpoint', sequence: 3 };

function refuse(owner: ReturnType<typeof makeBoundOwner>, ref: ResourceRef) {
  const ticket = issueResourceRead(owner.queryClient, ref, owner.capture);
  expect(observeResourceRefusal(owner.queryClient, ticket)).toBe(true);
  return ticket;
}

describe('resource refusal ledger', () => {
  it('derives existing query keys only', () => {
    expect(resourceKey(snapRef)).toEqual(queryKeys.storySnapshot(viewerId, storyId));
    expect(resourceKey(histRef)).toEqual(queryKeys.storyHistory(viewerId, storyId, {}));
    expect(resourceKey(cpRef)).toEqual(queryKeys.storyHistoricalScene(viewerId, storyId, 3));
  });

  it('writeStorySnapshot returns reconciliation acceptance', () => {
    const owner = makeBoundOwner();
    const first = ctx(owner);
    const second = ctx(owner);
    expect(writeStorySnapshot(owner.queryClient, second, makeStorySnapshot({ viewVersion: 4 }))).toBe(true);
    expect(writeStorySnapshot(owner.queryClient, first, makeStorySnapshot({ viewVersion: 4 }))).toBe(false);
    expect(writeStorySnapshot(owner.queryClient, { ...ctx(owner), source: 'read' }, makeStorySnapshot({ id: '99999999-9999-4999-8999-999999999999', viewVersion: 50 }))).toBe(false);
  });

  it('refusal advances to the highest issued epoch: earlier ticket and in-flight closures stay refused', () => {
    const owner = makeBoundOwner();
    const early = ctx(owner);
    const refusing = refuse(owner, snapRef);
    const later = ctx(owner); // issued after refusal
    const highest = refusing.epoch;
    expect(getResourceGate(owner.queryClient, snapRef)).toMatchObject({ refused: true, barrier: highest });
    // High-water: even a ticket issued before the refusing ticket cannot write; later ticket may.
    expect(writeStorySnapshot(owner.queryClient, { ...early, source: 'read' }, makeStorySnapshot({ viewVersion: 9 }))).toBe(false);
    expect(owner.queryClient.getQueryData(key)).toBeUndefined();
    expect(writeStorySnapshot(owner.queryClient, { ...later, source: 'read' }, makeStorySnapshot({ viewVersion: 9 }))).toBe(true);
  });

  it('a read issued after refusal cannot be refused by an older 404, and older read cannot refuse', () => {
    const owner = makeBoundOwner();
    const old = issueResourceRead(owner.queryClient, snapRef, owner.capture);
    refuse(owner, snapRef);
    expect(observeResourceRefusal(owner.queryClient, old)).toBe(false);
  });

  it('mutation with a higher viewVersion but pre-barrier epoch is refused; post-barrier mutation is refused while latched', () => {
    const owner = makeBoundOwner();
    writeStorySnapshot(owner.queryClient, ctx(owner), makeStorySnapshot({ viewVersion: 4, title: 'Base' }));
    const oldMutation = ctx(owner);
    refuse(owner, snapRef);
    expect(writeStorySnapshot(owner.queryClient, oldMutation, makeStorySnapshot({ viewVersion: 99, title: 'Old high' }))).toBe(false);
    expect(writeStorySnapshot(owner.queryClient, ctx(owner), makeStorySnapshot({ viewVersion: 100, title: 'Post' }))).toBe(false);
    expect(owner.queryClient.getQueryData(key)).toMatchObject({ current: { content: { title: 'Base' } } });
  });

  it('post-recovery stale closure keeps its original barrier', () => {
    const owner = makeBoundOwner();
    const before = captureResourceGate(owner.queryClient, snapRef, owner.capture);
    expect(before).not.toBeNull();
    refuse(owner, snapRef);
    expect(() => assertResourceGate(owner.queryClient, before!)).toThrow(WebOwnerInactive);
    expect(captureResourceGate(owner.queryClient, snapRef, owner.capture)).toBeNull();
    expect(captureResourceGate(owner.queryClient, snapRef, null)).toBeNull();
  });

  it('ancestor refusal closes descendants; descendant refusal leaves ancestor open; barrier is max', () => {
    const owner = makeBoundOwner();
    refuse(owner, cpRef);
    expect(getResourceGate(owner.queryClient, snapRef).refused).toBe(false);
    expect(getResourceGate(owner.queryClient, histRef).refused).toBe(false);
    const t = refuse(owner, snapRef);
    expect(getResourceGate(owner.queryClient, histRef)).toMatchObject({ refused: true, barrier: t.epoch });
    expect(getResourceGate(owner.queryClient, cpRef).refused).toBe(true);
  });

  it('independent story and client are unaffected', () => {
    const owner = makeBoundOwner();
    const other = makeBoundOwner(playerRef('c'));
    refuse(owner, snapRef);
    expect(getResourceGate(owner.queryClient, { ...snapRef, storyId: 'other' }).refused).toBe(false);
    expect(getResourceGate(other.queryClient, snapRef).refused).toBe(false);
  });

  it('same-owner suspend/resume and cache clear preserve refusal; new owner retires it', () => {
    const owner = makeBoundOwner();
    refuse(owner, snapRef);
    owner.fence.suspend();
    owner.fence.resumeSame(playerRef().tag);
    owner.queryClient.clear();
    clearStorySnapshotEpochs(owner.queryClient);
    expect(getResourceGate(owner.queryClient, snapRef).refused).toBe(true);
    expect(captureResourceGate(owner.queryClient, snapRef, owner.fence.capture())).toBeNull();
    releaseClientFence(owner.queryClient);
    const next = createOwnerFence(playerRef('d'));
    associateClientFence(owner.queryClient, next);
    expect(getResourceGate(owner.queryClient, snapRef).refused).toBe(false);
    expect(captureResourceGate(owner.queryClient, snapRef, next.capture())).not.toBeNull();
  });

  it('notifies subscribers with a stable snapshot between changes; recording is ignored behind a barrier', () => {
    const owner = makeBoundOwner();
    let calls = 0;
    const unsub = subscribeResourceGate(owner.queryClient, () => { calls += 1; });
    const a = getResourceGate(owner.queryClient, snapRef);
    expect(getResourceGate(owner.queryClient, snapRef)).toBe(a);
    const old = issueResourceRead(owner.queryClient, snapRef, owner.capture);
    refuse(owner, snapRef);
    expect(calls).toBe(1);
    expect(getResourceGate(owner.queryClient, snapRef)).not.toBe(a);
    expect(recordResourceRead(owner.queryClient, old)).toBe(false);
    unsub();
  });

  it('inactive capture or aborted signal cannot issue or refuse', () => {
    const owner = makeBoundOwner();
    const t = issueResourceRead(owner.queryClient, snapRef, owner.capture);
    const ac = new AbortController();
    ac.abort();
    expect(() => observeResourceRefusal(owner.queryClient, t, ac.signal)).toThrow(WebOwnerInactive);
    expect(() => issueResourceRead(owner.queryClient, snapRef, owner.capture, ac.signal)).toThrow(WebOwnerInactive);
    owner.fence.suspend();
    expect(() => observeResourceRefusal(owner.queryClient, t)).toThrow(WebOwnerInactive);
    expect(getResourceGate(owner.queryClient, snapRef).refused).toBe(false);
  });
});
