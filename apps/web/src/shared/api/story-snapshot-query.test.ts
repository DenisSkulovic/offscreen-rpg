import { afterEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from './query-keys';
import {
  playStorySnapshotQueryOptions,
  readPlayStorySnapshot,
  storySnapshotQueryOptions,
} from './story-snapshot-query';
import { shouldRetryQuery } from './query-defaults';
import {
  allocateStorySnapshotEpoch,
  peekStorySnapshotEpoch,
  writeStorySnapshot,
} from './story-snapshot-write';
import { WebOwnerInactive } from './web-owner';
import {
  getResourceGate,
  recordResourceRead,
  type ResourceRef,
} from './resource-read-authority';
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

describe('guarded snapshot read authority', () => {
  const ref: ResourceRef = {
    viewerId,
    storyId: fixtureIds.storyId,
    kind: 'snapshot',
  };
  const refused = (o: ReturnType<typeof makeBoundOwner>) =>
    getResourceGate(o.queryClient, ref).refused;

  it('fresh hydration through both options accepts and stays open', async () => {
    const owner = makeBoundOwner();
    install(() => markedResponse(owner.capture.ref.tag, { body: pendingStory(3, 'Fresh') }));
    const a = await owner.queryClient.fetchQuery(
      storySnapshotQueryOptions(owner.capture, viewerId, fixtureIds.storyId),
    );
    expect(a.viewVersion).toBe(3);
    expect(refused(owner)).toBe(false);
    expect(peekEpoch(owner)).toBeGreaterThan(0);
  });

  function peekEpoch(o: ReturnType<typeof makeBoundOwner>) {
    return peekStorySnapshotEpoch(o.queryClient, viewerId, fixtureIds.storyId);
  }

  it('a returned domain 404 latches refusal and the read still errors', async () => {
    const owner = makeBoundOwner();
    install(() => markedResponse(owner.capture.ref.tag, { status: 404 }));
    await expect(
      owner.queryClient.fetchQuery({
        ...playStorySnapshotQueryOptions(owner.capture, viewerId, fixtureIds.storyId),
        staleTime: 0,
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(refused(owner)).toBe(true);
  });

  it('503 and abort do not create a refusal (negative)', async () => {
    const owner = makeBoundOwner();
    install(() => markedResponse(owner.capture.ref.tag, { status: 503 }));
    await expect(
      readPlayStorySnapshot(owner.queryClient, owner.capture, viewerId, fixtureIds.storyId),
    ).rejects.toMatchObject({ status: 0 });
    expect(refused(owner)).toBe(false);
    const ac = new AbortController();
    ac.abort();
    await expect(
      readPlayStorySnapshot(owner.queryClient, owner.capture, viewerId, fixtureIds.storyId, ac.signal),
    ).rejects.toBeInstanceOf(WebOwnerInactive);
    expect(refused(owner)).toBe(false);
  });

  it('a stale 404 older than an accepted read does not refuse (negative)', async () => {
    const owner = makeBoundOwner();
    const gate = deferred<Response>();
    let n = 0;
    install(() =>
      n++ === 0
        ? (gate.promise as unknown as Response)
        : markedResponse(owner.capture.ref.tag, { body: pendingStory(4, 'Newer') }),
    );
    const older = readPlayStorySnapshot(owner.queryClient, owner.capture, viewerId, fixtureIds.storyId);
    await flush();
    const newer = await readPlayStorySnapshot(owner.queryClient, owner.capture, viewerId, fixtureIds.storyId);
    expect(recordResourceRead(owner.queryClient, newer.ticket)).toBe(true);
    const outcome = expect(older).rejects.toMatchObject({ status: 404 });
    gate.resolve(markedResponse(owner.capture.ref.tag, { status: 404 }));
    await outcome;
    expect(refused(owner)).toBe(false);
  });

  it('an old higher-viewVersion GET completing after a refusal is discarded (negative)', async () => {
    const owner = makeBoundOwner();
    const gate = deferred<Response>();
    let n = 0;
    install(() =>
      n++ === 0
        ? (gate.promise as unknown as Response)
        : markedResponse(owner.capture.ref.tag, { status: 404 }),
    );
    const old = owner.queryClient.fetchQuery({
      ...playStorySnapshotQueryOptions(owner.capture, viewerId, fixtureIds.storyId),
      staleTime: 0,
    });
    const outcome = expect(old).rejects.toBeInstanceOf(WebOwnerInactive);
    await flush();
    await expect(
      readPlayStorySnapshot(owner.queryClient, owner.capture, viewerId, fixtureIds.storyId),
    ).rejects.toMatchObject({ status: 404 });
    expect(refused(owner)).toBe(true);
    gate.resolve(markedResponse(owner.capture.ref.tag, { body: pendingStory(99, 'Old higher') }));
    await outcome;
    expect(owner.queryClient.getQueryData(key)).toBeUndefined();
  });

  it('a foreign story id in the body is rejected and not cached (negative)', async () => {
    const owner = makeBoundOwner();
    install(() =>
      markedResponse(owner.capture.ref.tag, {
        body: { ...pendingStory(3, 'Foreign'), id: 'other-story' },
      }),
    );
    await expect(
      owner.queryClient.fetchQuery({
        ...playStorySnapshotQueryOptions(owner.capture, viewerId, fixtureIds.storyId),
        staleTime: 0,
      }),
    ).rejects.toBeDefined();
    expect(owner.queryClient.getQueryData(key)).toBeUndefined();
    expect(refused(owner)).toBe(false);
  });
});
