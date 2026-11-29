import { afterEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from './query-keys';
import {
  playStorySnapshotQueryOptions,
  storySnapshotQueryOptions,
} from './story-snapshot-query';
import { shouldRetryQuery } from './query-defaults';
import {
  allocateStorySnapshotEpoch,
  writeStorySnapshot,
} from './story-snapshot-write';
import { WebOwnerInactive } from './web-owner';
import { makeStorySnapshot, fixtureIds } from '@/src/test/story-fixtures';
import {
  deferred,
  flush,
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
} from '@/src/test/web-owner-fixture';

const viewerId = 'viewer-1';
const key = queryKeys.storySnapshot(viewerId, fixtureIds.storyId);

afterEach(() => {
  vi.unstubAllGlobals();
});

function install(respond: Parameters<typeof makeFetchStub>[0]) {
  const f = makeFetchStub(respond);
  vi.stubGlobal('fetch', f.stub);
  return f;
}

function pendingStory(viewVersion: number, title: string) {
  return makeStorySnapshot({
    viewVersion,
    title,
    canRespond: false,
    interaction: null,
    resolution: { state: 'pending', evidence: 'committed', version: 1 },
  });
}

describe('storySnapshotQueryOptions hydration freshness', () => {
  it('does not refetch immediately when hydrated data is still fresh (no double GET)', async () => {
    const story = makeStorySnapshot();
    const owner = makeBoundOwner();
    const f = install(() => markedResponse(owner.capture.ref.tag, { body: story }));
    const options = storySnapshotQueryOptions(owner.capture, viewerId, story.id);
    owner.queryClient.setQueryData(options.queryKey, story);
    await owner.queryClient.fetchQuery(options);
    expect(f.calls).toHaveLength(0);
  });

  it('reads through the guarded v1 path with the owner header when stale', async () => {
    const story = makeStorySnapshot({ title: 'Fetched' });
    const owner = makeBoundOwner();
    const f = install(() => markedResponse(owner.capture.ref.tag, { body: story }));
    const result = await owner.queryClient.fetchQuery(
      storySnapshotQueryOptions(owner.capture, viewerId, story.id),
    );
    expect(result.current.content.title).toBe('Fetched');
    expect(f.calls).toEqual([
      {
        url: `/api/web/v1/stories/${story.id}`,
        method: 'GET',
        ownerHeader: owner.capture.ref.tag,
      },
    ]);
  });
});

describe('playStorySnapshotQueryOptions write gate', () => {
  it('keeps the newer cached scene when a stale GET returns (negative)', async () => {
    const newer = pendingStory(5, 'Authoritative');
    const stale = pendingStory(4, 'Stale GET');
    const owner = makeBoundOwner();
    install(() => markedResponse(owner.capture.ref.tag, { body: stale }));
    writeStorySnapshot(
      owner.queryClient,
      {
        viewerId,
        storyId: newer.id,
        capture: owner.capture,
        requestEpoch: allocateStorySnapshotEpoch(owner.queryClient, owner.capture),
      },
      newer,
    );
    const result = await owner.queryClient.fetchQuery({
      ...playStorySnapshotQueryOptions(owner.capture, viewerId, newer.id),
      staleTime: 0,
    });
    expect(result.current.content.title).toBe('Authoritative');
    expect(result.viewVersion).toBe(5);
  });

  it('allocates the epoch before the GET: an equal-version newer request wins regardless of arrival', async () => {
    const owner = makeBoundOwner();
    const gate = deferred<Response>();
    install(() => gate.promise as unknown as Response);
    const query = owner.queryClient.fetchQuery({
      ...playStorySnapshotQueryOptions(owner.capture, viewerId, fixtureIds.storyId),
      staleTime: 0,
    });
    await flush();
    // A request issued after the GET started gets a later epoch.
    writeStorySnapshot(
      owner.queryClient,
      {
        viewerId,
        storyId: fixtureIds.storyId,
        capture: owner.capture,
        requestEpoch: allocateStorySnapshotEpoch(owner.queryClient, owner.capture),
      },
      pendingStory(5, 'Newer request'),
    );
    gate.resolve(
      markedResponse(owner.capture.ref.tag, { body: pendingStory(5, 'Older request, same version') }),
    );
    const result = await query;
    expect(result.current.content.title).toBe('Newer request');
    expect(owner.queryClient.getQueryData<{ current: { content: { title: string } } }>(key)?.current.content.title).toBe(
      'Newer request',
    );
  });

  it('a valid higher domain version still wins over an earlier-epoch write', async () => {
    const owner = makeBoundOwner();
    const gate = deferred<Response>();
    install(() => gate.promise as unknown as Response);
    const query = owner.queryClient.fetchQuery({
      ...playStorySnapshotQueryOptions(owner.capture, viewerId, fixtureIds.storyId),
      staleTime: 0,
    });
    await flush();
    writeStorySnapshot(
      owner.queryClient,
      {
        viewerId,
        storyId: fixtureIds.storyId,
        capture: owner.capture,
        requestEpoch: allocateStorySnapshotEpoch(owner.queryClient, owner.capture),
      },
      pendingStory(5, 'Lower version, later epoch'),
    );
    gate.resolve(markedResponse(owner.capture.ref.tag, { body: pendingStory(6, 'Higher version') }));
    expect((await query).current.content.title).toBe('Higher version');
  });

  it('refuses a write for a foreign epoch or a foreign client capture (negative)', () => {
    const owner = makeBoundOwner();
    const other = makeBoundOwner();
    const story = pendingStory(5, 'X');
    const epoch = allocateStorySnapshotEpoch(owner.queryClient, owner.capture);
    expect(() =>
      writeStorySnapshot(
        owner.queryClient,
        { viewerId, storyId: story.id, capture: owner.capture, requestEpoch: epoch + 50 },
        story,
      ),
    ).toThrow(WebOwnerInactive);
    expect(() =>
      writeStorySnapshot(
        owner.queryClient,
        { viewerId, storyId: story.id, capture: other.capture, requestEpoch: epoch },
        story,
      ),
    ).toThrow(WebOwnerInactive);
    expect(() => allocateStorySnapshotEpoch(owner.queryClient, other.capture)).toThrow(WebOwnerInactive);
    expect(owner.queryClient.getQueryData(key)).toBeUndefined();
  });

  it('a suspended owner allocates no epoch, issues no GET and writes nothing (negative)', async () => {
    const owner = makeBoundOwner();
    const f = install(() => markedResponse(owner.capture.ref.tag, { body: pendingStory(5, 'X') }));
    owner.fence.suspend();
    await expect(
      owner.queryClient.fetchQuery({
        ...playStorySnapshotQueryOptions(owner.capture, viewerId, fixtureIds.storyId),
        staleTime: 0,
      }),
    ).rejects.toBeInstanceOf(WebOwnerInactive);
    expect(f.calls).toHaveLength(0);
    expect(owner.queryClient.getQueryData(key)).toBeUndefined();
  });

  it('does not populate Query when the owner is suspended mid-GET (negative)', async () => {
    const owner = makeBoundOwner();
    const gate = deferred<Response>();
    install(() => gate.promise as unknown as Response);
    const query = owner.queryClient.fetchQuery({
      ...playStorySnapshotQueryOptions(owner.capture, viewerId, fixtureIds.storyId),
      staleTime: 0,
    });
    const outcome = expect(query).rejects.toBeInstanceOf(WebOwnerInactive);
    await flush();
    owner.fence.suspend();
    gate.resolve(markedResponse(owner.capture.ref.tag, { body: pendingStory(9, 'Late old owner') }));
    await outcome;
    expect(owner.queryClient.getQueryData(key)).toBeUndefined();
  });

  it('same-tag old activation cannot write after resume (negative)', () => {
    const owner = makeBoundOwner();
    const epoch = allocateStorySnapshotEpoch(owner.queryClient, owner.capture);
    owner.fence.suspend();
    expect(owner.fence.resumeSame(owner.capture.ref.tag)).toBe(true);
    expect(() =>
      writeStorySnapshot(
        owner.queryClient,
        { viewerId, storyId: fixtureIds.storyId, capture: owner.capture, requestEpoch: epoch },
        pendingStory(5, 'Old activation'),
      ),
    ).toThrow(WebOwnerInactive);
    expect(owner.queryClient.getQueryData(key)).toBeUndefined();
  });
});

describe('query retry policy', () => {
  it('does not retry WebOwnerInactive (no status) but still retries one 503', () => {
    expect(shouldRetryQuery(0, new WebOwnerInactive())).toBe(false);
    expect(shouldRetryQuery(0, Object.assign(new Error('x'), { status: 503 }))).toBe(true);
    expect(shouldRetryQuery(1, Object.assign(new Error('x'), { status: 503 }))).toBe(false);
  });
});
