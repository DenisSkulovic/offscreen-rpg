import { afterEach, describe, expect, it, vi } from 'vitest';
import { InfiniteQueryObserver, QueryObserver } from '@tanstack/react-query';
import { storyHistoryInfiniteOptions } from './story-history-query';
import {
  storyHistoricalSceneOptions,
  type CheckpointSelection,
} from './story-historical-query';
import {
  playStorySnapshotQueryOptions,
  readPlayStorySnapshot,
} from './story-snapshot-query';
import {
  allocateStorySnapshotEpoch,
  writeStorySnapshot,
} from './story-snapshot-write';
import { dehydrate, hydrate, type QueryClient } from '@tanstack/react-query';
import {
  assertAdmission,
  captureResourceGate,
  getResourceGate,
  issueResourceRead,
  observeResourceRefusal,
  recoverResource,
  subscribeResourceGate,
} from './resource-read-authority';
import { makeStorySnapshot, fixtureIds } from '@/src/test/story-fixtures';
import {
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
} from '@/src/test/web-owner-fixture';

const viewerId = 'viewer-1';
const storyId = fixtureIds.storyId;
const SEQ = 7;
const HASH = 'a'.repeat(64);
const historyRef = { viewerId, storyId, kind: 'history' } as const;
const checkpointRef = {
  viewerId,
  storyId,
  kind: 'checkpoint',
  sequence: SEQ,
} as const;

afterEach(() => {
  vi.unstubAllGlobals();
});

function scene(passageId?: string) {
  const base = makeStorySnapshot({ canRespond: false, interaction: null });
  return {
    ...base,
    ...(passageId ? { current: { ...base.current, id: passageId } } : {}),
    asOfSequence: SEQ,
    checkpointHash: HASH,
    canon: { rootHash: null, rootRevision: 0 },
    canRespond: false,
  };
}

describe('checkpoint committed recovery', () => {
  it('stays closed until the exact selected result commits, then opens only that key', async () => {
    const owner = makeBoundOwner();
    let mode: 'ok' | '404' | 'wrong' = 'ok';
    const f = makeFetchStub(() =>
      mode === '404'
        ? markedResponse(owner.capture.ref.tag, { status: 404 })
        : markedResponse(owner.capture.ref.tag, {
            body: scene(mode === 'wrong' ? 'other-passage' : undefined),
          }),
    );
    vi.stubGlobal('fetch', f.stub);
    const gen = { value: 1 };
    const selection: CheckpointSelection = {
      passageId: fixtureIds.passageId,
      generation: 1,
      isCurrent: () => gen.value === 1,
    };
    const obs = new QueryObserver(
      owner.queryClient,
      storyHistoricalSceneOptions(
        owner.capture,
        viewerId,
        storyId,
        SEQ,
        selection,
      ),
    );
    const unsub = obs.subscribe(() => {});
    await vi.waitFor(() => expect(obs.getCurrentResult().isSuccess).toBe(true));
    mode = '404';
    expect((await obs.refetch()).isError).toBe(true);
    expect(getResourceGate(owner.queryClient, checkpointRef).refused).toBe(
      true,
    );
    let notified = 0;
    const off = subscribeResourceGate(owner.queryClient, () => (notified += 1));
    const refetch = (o: { cancelRefetch: true; throwOnError: true }) =>
      obs.refetch(o);

    // Negative: not latched history cannot be recovered; wrong passage leaves latch closed.
    expect(
      await recoverResource(
        owner.queryClient,
        historyRef,
        owner.capture,
        refetch,
      ),
    ).toBe(false);
    mode = 'wrong';
    expect(
      await recoverResource(
        owner.queryClient,
        checkpointRef,
        owner.capture,
        refetch,
        selection,
      ),
    ).toBe(false);
    expect(getResourceGate(owner.queryClient, checkpointRef).refused).toBe(
      true,
    );
    expect(notified).toBe(0);

    // Obsolete selection (A->B->A) cannot recover.
    mode = 'ok';
    gen.value = 2;
    expect(
      await recoverResource(
        owner.queryClient,
        checkpointRef,
        owner.capture,
        refetch,
        selection,
      ),
    ).toBe(false);
    gen.value = 1;

    // Two same-tick Check clicks: exactly one flight / one fresh GET.
    const before = f.calls.length;
    const [a, b] = await Promise.all([
      recoverResource(
        owner.queryClient,
        checkpointRef,
        owner.capture,
        refetch,
        selection,
      ),
      recoverResource(
        owner.queryClient,
        checkpointRef,
        owner.capture,
        refetch,
        selection,
      ),
    ]);
    expect([a, b]).toEqual([true, false]);
    expect(f.calls.length - before).toBe(1);
    expect(getResourceGate(owner.queryClient, checkpointRef).refused).toBe(
      false,
    );
    expect(notified).toBe(1);
    off();
    unsub();
  });
});

describe('chronology committed recovery', () => {
  it('refetches every loaded page from latest; partial or second-page failure stays closed', async () => {
    const owner = makeBoundOwner();
    let mode: 'ok' | '404' | 'page2-fail' = 'ok';
    const f = makeFetchStub((call) => {
      const second = call.url.includes('before=5');
      if (mode === '404' && !second)
        return markedResponse(owner.capture.ref.tag, { status: 404 });
      if (mode === 'page2-fail' && second)
        return markedResponse(owner.capture.ref.tag, { status: 500 });
      return markedResponse(owner.capture.ref.tag, {
        body: { items: [], nextBefore: second ? null : 5 },
      });
    });
    vi.stubGlobal('fetch', f.stub);
    const obs = new InfiniteQueryObserver(
      owner.queryClient,
      storyHistoryInfiniteOptions(owner.capture, viewerId, storyId),
    );
    const unsub = obs.subscribe(() => {});
    await obs.refetch();
    await obs.fetchNextPage();
    expect(obs.getCurrentResult().data?.pages).toHaveLength(2);

    mode = '404';
    expect((await obs.refetch()).isError).toBe(true);
    expect(getResourceGate(owner.queryClient, historyRef).refused).toBe(true);
    const refetch = (o: { cancelRefetch: true; throwOnError: true }) =>
      obs.refetch(o);

    mode = 'page2-fail';
    expect(
      await recoverResource(
        owner.queryClient,
        historyRef,
        owner.capture,
        refetch,
      ),
    ).toBe(false);
    expect(getResourceGate(owner.queryClient, historyRef).refused).toBe(true);

    mode = 'ok';
    const start = f.calls.length;
    expect(
      await recoverResource(
        owner.queryClient,
        historyRef,
        owner.capture,
        refetch,
      ),
    ).toBe(true);
    expect(
      f.calls.slice(start).map((c) => c.url.split('/stories/')[1]),
    ).toEqual([`${storyId}/history`, `${storyId}/history?before=5`]);
    expect(getResourceGate(owner.queryClient, historyRef).refused).toBe(false);
    unsub();
  });
});

const snapshotRef = { viewerId, storyId, kind: 'snapshot' } as const;
type Refetch = (o: {
  cancelRefetch: true;
  throwOnError: true;
}) => Promise<{ status: string; data: unknown }>;

/** Per-call plan: a Response, or a deferred the test releases later. */
function planned(owner: ReturnType<typeof makeBoundOwner>) {
  const tag = owner.capture.ref.tag;
  const plan = new Map<number, Response | Promise<Response>>();
  const f = makeFetchStub(
    (_c, i) =>
      plan.get(i) ??
      markedResponse(tag, { body: makeStorySnapshot({ viewVersion: 3 }) }),
  );
  vi.stubGlobal('fetch', f.stub);
  const hold = (index: number) => {
    let release!: (r: Response) => void;
    plan.set(index, new Promise<Response>((r) => (release = r)));
    return (r: Response) => release(r);
  };
  const snap = (v: number) =>
    markedResponse(tag, { body: makeStorySnapshot({ viewVersion: v }) });
  const gone = () => markedResponse(tag, { status: 404 });
  return { plan, f, hold, snap, gone, tag };
}

function snapshotObserver(owner: ReturnType<typeof makeBoundOwner>) {
  const obs = new QueryObserver(
    owner.queryClient,
    playStorySnapshotQueryOptions(owner.capture, viewerId, storyId),
  );
  const unsub = obs.subscribe(() => {});
  return { obs, unsub, refetch: ((o) => obs.refetch(o)) as Refetch };
}

const version = (c: QueryClient) =>
  (
    c.getQueryData(
      snapshotRef && ['viewer', viewerId, 'story', storyId, 'snapshot'],
    ) as { viewVersion: number } | undefined
  )?.viewVersion;
const refused = (
  c: QueryClient,
  ref: Parameters<typeof getResourceGate>[1] = snapshotRef,
) => getResourceGate(c, ref).refused;

async function latch(
  owner: ReturnType<typeof makeBoundOwner>,
  p: ReturnType<typeof planned>,
  obs: { refetch: () => Promise<{ isError: boolean }> },
) {
  await obs.refetch(); // call 0: cached v3
  p.plan.set(p.f.calls.length, p.gone());
  expect((await obs.refetch()).isError).toBe(true);
  expect(refused(owner.queryClient)).toBe(true);
  expect(version(owner.queryClient)).toBe(3);
}

describe('snapshot committed recovery', () => {
  it('commits via a W03-accepted read; old higher snapshot and old 404 cannot overwrite or relatch', async () => {
    const owner = makeBoundOwner();
    const p = planned(owner);
    const { obs, refetch } = snapshotObserver(owner);
    await vi.waitFor(() => expect(version(owner.queryClient)).toBe(3)); // call 0
    const releaseOld404 = p.hold(1);
    const oldRead = readPlayStorySnapshot(
      owner.queryClient,
      owner.capture,
      viewerId,
      storyId,
    ).catch(() => 'old-404');
    const releaseOldHigher = p.hold(2);
    const oldObserver = obs.refetch().catch(() => 'cancelled');
    p.plan.set(3, p.gone());
    await expect(
      readPlayStorySnapshot(
        owner.queryClient,
        owner.capture,
        viewerId,
        storyId,
      ),
    ).rejects.toBeDefined();
    expect(refused(owner.queryClient)).toBe(true);
    let notified = 0;
    const off = subscribeResourceGate(owner.queryClient, () => (notified += 1));
    p.plan.set(4, p.snap(5));
    const ok = await recoverResource(
      owner.queryClient,
      snapshotRef,
      owner.capture,
      refetch,
    );
    expect(ok).toBe(true);
    expect(version(owner.queryClient)).toBe(5);
    expect(refused(owner.queryClient)).toBe(false);
    expect(notified).toBe(1);
    releaseOldHigher(p.snap(9));
    releaseOld404(p.gone());
    await Promise.all([oldRead, oldObserver]);
    expect(version(owner.queryClient)).toBe(5);
    expect(refused(owner.queryClient)).toBe(false);
    off();
  });

  it('ordinary reads stay refused while latched; hydration, SSE invalidation, mutation write and error reset never restore', async () => {
    const owner = makeBoundOwner();
    const p = planned(owner);
    const { obs } = snapshotObserver(owner);
    await latch(owner, p, obs);
    p.plan.set(p.f.calls.length, p.snap(7));
    const r = await obs.refetch();
    expect(r.isError).toBe(true);
    expect(version(owner.queryClient)).toBe(3);
    p.plan.set(p.f.calls.length, p.snap(8));
    await owner.queryClient.invalidateQueries({
      queryKey: ['viewer', viewerId, 'story', storyId, 'snapshot'],
    });
    const epoch = allocateStorySnapshotEpoch(owner.queryClient, owner.capture);
    expect(
      writeStorySnapshot(
        owner.queryClient,
        { viewerId, storyId, capture: owner.capture, requestEpoch: epoch },
        makeStorySnapshot({ viewVersion: 11 }),
      ),
    ).toBe(false);
    const donor = makeBoundOwner();
    donor.queryClient.setQueryData(
      ['viewer', viewerId, 'story', storyId, 'snapshot'],
      makeStorySnapshot({ viewVersion: 12 }),
    );
    hydrate(owner.queryClient, dehydrate(donor.queryClient));
    owner.queryClient
      .getQueryCache()
      .find({
        queryKey: ['viewer', viewerId, 'story', storyId, 'snapshot'],
        exact: true,
      })
      ?.reset();
    expect(refused(owner.queryClient)).toBe(true);
  });

  it('a fresh 404 during recovery, abort, and owner change each leave the latch closed', async () => {
    for (const how of ['fresh404', 'abort', 'owner'] as const) {
      const owner = makeBoundOwner();
      const p = planned(owner);
      const { obs, refetch } = snapshotObserver(owner);
      await latch(owner, p, obs);
      const n = p.f.calls.length;
      const release = how === 'fresh404' ? undefined : p.hold(n);
      if (how === 'fresh404') p.plan.set(n, p.gone());
      const flight = recoverResource(
        owner.queryClient,
        snapshotRef,
        owner.capture,
        refetch,
      );
      if (how === 'abort') {
        await vi.waitFor(() => expect(p.f.calls.length).toBe(n + 1));
        await owner.queryClient.cancelQueries({
          queryKey: ['viewer', viewerId, 'story', storyId, 'snapshot'],
          exact: true,
        });
      }
      if (how === 'owner') {
        await vi.waitFor(() => expect(p.f.calls.length).toBe(n + 1));
        owner.fence.retire();
      }
      release?.(p.snap(6));
      expect(await flight).toBe(false);
      expect(version(owner.queryClient)).not.toBe(6);
      if (how !== 'owner') expect(refused(owner.queryClient)).toBe(true);
    }
  });

  it('a second explicit Check after a failed flight can commit; descendants need their own recovery', async () => {
    const owner = makeBoundOwner();
    const p = planned(owner);
    const { obs, refetch } = snapshotObserver(owner);
    await latch(owner, p, obs);
    const hist = new InfiniteQueryObserver(
      owner.queryClient,
      storyHistoryInfiniteOptions(owner.capture, viewerId, storyId),
    );
    const histRefetch: Refetch = (o) => hist.refetch(o);
    const histUnsub = hist.subscribe(() => {});
    expect(refused(owner.queryClient, historyRef)).toBe(true); // inherited
    expect(
      await recoverResource(
        owner.queryClient,
        historyRef,
        owner.capture,
        histRefetch,
      ),
    ).toBe(false); // ancestor refused
    p.plan.set(p.f.calls.length, p.snap(5));
    expect(
      await recoverResource(
        owner.queryClient,
        snapshotRef,
        owner.capture,
        refetch,
      ),
    ).toBe(true);
    expect(refused(owner.queryClient)).toBe(false);
    expect(refused(owner.queryClient, historyRef)).toBe(true); // not cleared by ancestor
    p.plan.set(
      p.f.calls.length,
      markedResponse(p.tag, { body: { items: [], nextBefore: null } }),
    );
    expect(
      await recoverResource(
        owner.queryClient,
        historyRef,
        owner.capture,
        histRefetch,
      ),
    ).toBe(true);
    expect(refused(owner.queryClient, historyRef)).toBe(false);
    histUnsub();
  });
});

describe('checkpoint generation A->B->A mid-flight', () => {
  it('earlier flight is invalidated even when the selection returns to the same passage', async () => {
    const owner = makeBoundOwner();
    const tag = owner.capture.ref.tag;
    let calls = 0;
    let release!: (r: Response) => void;
    const f = makeFetchStub(() => {
      calls += 1;
      if (calls === 1) return markedResponse(tag, { status: 404 });
      return new Promise<Response>((r) => (release = r));
    });
    vi.stubGlobal('fetch', f.stub);
    const gen = { value: 1 };
    const selection: CheckpointSelection = {
      passageId: fixtureIds.passageId,
      generation: 1,
      isCurrent: () => gen.value === 1,
    };
    const obs = new QueryObserver(
      owner.queryClient,
      storyHistoricalSceneOptions(
        owner.capture,
        viewerId,
        storyId,
        SEQ,
        selection,
      ),
    );
    const unsub = obs.subscribe(() => {});
    await vi.waitFor(() =>
      expect(getResourceGate(owner.queryClient, checkpointRef).refused).toBe(
        true,
      ),
    );
    const flight = recoverResource(
      owner.queryClient,
      checkpointRef,
      owner.capture,
      (o) => obs.refetch(o),
      selection,
    );
    await vi.waitFor(() => expect(release).toBeDefined());
    gen.value = 2; // generation B
    gen.value = 3; // back to the same passage = a new generation, not generation 1
    release(markedResponse(tag, { body: scene() }));
    expect(await flight).toBe(false);
    expect(getResourceGate(owner.queryClient, checkpointRef).refused).toBe(
      true,
    );
    unsub();
  });
});

describe('recovery caller predicate', () => {
  it('a non-current caller issues no refetch; default behavior is unchanged', async () => {
    const owner = makeBoundOwner();
    const ticket = issueResourceRead(owner.queryClient, historyRef, owner.capture);
    expect(observeResourceRefusal(owner.queryClient, ticket)).toBe(true);
    const refetch = vi.fn(async () => ({ status: 'error', data: undefined }));
    expect(
      await recoverResource(
        owner.queryClient,
        historyRef,
        owner.capture,
        refetch,
        undefined,
        () => false,
      ),
    ).toBe(false);
    expect(refetch).not.toHaveBeenCalled();
    await recoverResource(owner.queryClient, historyRef, owner.capture, refetch);
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});

describe('play admission', () => {
  it('requires an open root gate and the current mode; a null root is refusal', () => {
    const owner = makeBoundOwner();
    const root = captureResourceGate(
      owner.queryClient,
      snapshotRef,
      owner.capture,
    );
    expect(root).not.toBeNull();
    let current = true;
    const admission = { root, isCurrentMode: () => current };
    expect(() => assertAdmission(owner.queryClient, admission)).not.toThrow();
    expect(() =>
      assertAdmission(owner.queryClient, {
        root: null,
        isCurrentMode: () => true,
      }),
    ).toThrow();
    current = false;
    expect(() => assertAdmission(owner.queryClient, admission)).toThrow();
  });
});
