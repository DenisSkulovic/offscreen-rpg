import { describe, expect, it } from 'vitest';
import { queryKeys } from './query-keys';
import { makeStorySnapshot, fixtureIds } from '@/src/test/story-fixtures';
import { makeBoundOwner, playerRef } from '@/src/test/web-owner-fixture';
import { WebOwnerInactive } from './web-owner';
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
