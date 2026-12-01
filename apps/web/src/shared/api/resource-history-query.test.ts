import { afterEach, describe, expect, it, vi } from 'vitest';
import { InfiniteQueryObserver, QueryObserver } from '@tanstack/react-query';
import { storyHistoryInfiniteOptions } from './story-history-query';
import {
  storyHistoricalSceneOptions,
  type CheckpointSelection,
} from './story-historical-query';
import { getResourceGate } from './resource-read-authority';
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
const chronologyRef = { viewerId, storyId, kind: 'history' } as const;
const checkpointRef = {
  viewerId,
  storyId,
  kind: 'checkpoint',
  sequence: SEQ,
} as const;

afterEach(() => {
  vi.unstubAllGlobals();
});

function scene(over: { sequence?: number; id?: string } = {}) {
  return {
    ...makeStorySnapshot({ canRespond: false, interaction: null }),
    ...(over.id ? { id: over.id } : {}),
    asOfSequence: over.sequence ?? SEQ,
    checkpointHash: HASH,
    canon: { rootHash: null, rootRevision: 0 },
    canRespond: false,
  };
}

function historyPage(nextBefore: number | null) {
  return { items: [], nextBefore };
}

function setup(respond: (url: string) => (tag: string) => Response) {
  const owner = makeBoundOwner();
  const f = makeFetchStub((call) => respond(call.url)(owner.capture.ref.tag));
  vi.stubGlobal('fetch', f.stub);
  return { owner, f };
}

const isHistory = (url: string) => url.includes('/history');

function selectionFor(passageId: string, current = { value: true }) {
  const selection: CheckpointSelection = {
    passageId,
    generation: 1,
    isCurrent: () => current.value,
  };
  return { selection, current };
}

function checkpointObserver(
  owner: ReturnType<typeof makeBoundOwner>,
  selection?: CheckpointSelection,
) {
  return new QueryObserver(
    owner.queryClient,
    storyHistoricalSceneOptions(
      owner.capture,
      viewerId,
      storyId,
      SEQ,
      selection,
    ),
  );
}

function historyObserver(owner: ReturnType<typeof makeBoundOwner>) {
  return new InfiniteQueryObserver(
    owner.queryClient,
    storyHistoryInfiniteOptions(owner.capture, viewerId, storyId),
  );
}

describe('guarded chronology and checkpoint GETs', () => {
  it('keeps the default history key and numeric cursor chain', async () => {
    const { owner, f } = setup(
      (url) => (tag) =>
        markedResponse(tag, {
          body: historyPage(url.endsWith('/history') ? 5 : null),
        }),
    );
    const observer = historyObserver(owner);
    expect(observer.options.queryKey).toEqual([
      'viewer',
      viewerId,
      'story',
      storyId,
      'history',
      {},
    ]);
    await observer.refetch();
    await observer.fetchNextPage();
    expect(f.calls.map((c) => c.url.split('/stories/')[1])).toEqual([
      `${storyId}/history`,
      `${storyId}/history?before=5`,
    ]);
  });

  it('chronology 404 refuses selected checkpoint; checkpoint 404 does not hide chronology', async () => {
    const a = setup(
      (url) => (tag) =>
        markedResponse(
          tag,
          isHistory(url) ? { status: 404 } : { body: scene() },
        ),
    );
    const { selection } = selectionFor(fixtureIds.passageId);
    const cp = checkpointObserver(a.owner, selection);
    await cp.refetch();
    expect(getResourceGate(a.owner.queryClient, checkpointRef).refused).toBe(
      false,
    );
    const hist = historyObserver(a.owner);
    const r = await hist.refetch();
    expect(r.isError).toBe(true);
    expect(getResourceGate(a.owner.queryClient, chronologyRef).refused).toBe(
      true,
    );
    expect(getResourceGate(a.owner.queryClient, checkpointRef).refused).toBe(
      true,
    );

    const b = setup(
      (url) => (tag) =>
        markedResponse(
          tag,
          isHistory(url) ? { body: historyPage(null) } : { status: 404 },
        ),
    );
    const cp2 = checkpointObserver(
      b.owner,
      selectionFor(fixtureIds.passageId).selection,
    );
    expect((await cp2.refetch()).isError).toBe(true);
    await historyObserver(b.owner).refetch();
    expect(getResourceGate(b.owner.queryClient, checkpointRef).refused).toBe(
      true,
    );
    expect(getResourceGate(b.owner.queryClient, chronologyRef).refused).toBe(
      false,
    );
  });

  it('refused ancestor admits no stale history page', async () => {
    let release!: (r: Response) => void;
    const owner = makeBoundOwner();
    const f = makeFetchStub((call) => {
      if (call.url.endsWith(`/stories/${storyId}`)) {
        return markedResponse(owner.capture.ref.tag, { status: 404 });
      }
      return new Promise<Response>((res) => {
        release = res;
      }) as unknown as Response;
    });
    vi.stubGlobal('fetch', f.stub);
    const hist = historyObserver(owner);
    const pending = hist.refetch();
    await vi.waitFor(() => expect(release).toBeDefined());
    const { readPlayStorySnapshot } = await import('./story-snapshot-query');
    await expect(
      readPlayStorySnapshot(
        owner.queryClient,
        owner.capture,
        viewerId,
        storyId,
      ),
    ).rejects.toBeDefined();
    release(markedResponse(owner.capture.ref.tag, { body: historyPage(null) }));
    const result = await pending;
    expect(result.isError).toBe(true);
    expect(result.data).toBeUndefined();
  });

  it('selected exact checkpoint returns data and records eligible read', async () => {
    const { owner } = setup(
      () => (tag) => markedResponse(tag, { body: scene() }),
    );
    const { selection } = selectionFor(fixtureIds.passageId);
    const r = await checkpointObserver(owner, selection).refetch();
    expect(r.isSuccess).toBe(true);
    expect(r.data?.asOfSequence).toBe(SEQ);
  });

  it('wrong sequence, wrong passage and obsolete selection error without clearing', async () => {
    const wrongSeq = setup(
      () => (tag) =>
        markedResponse(tag, { body: scene({ sequence: SEQ + 1 }) }),
    );
    const s1 = selectionFor(fixtureIds.passageId).selection;
    const r1 = await checkpointObserver(wrongSeq.owner, s1).refetch();
    expect(r1.isError).toBe(true);
    expect(r1.data).toBeUndefined();

    const wrongPassage = setup(
      () => (tag) => markedResponse(tag, { body: scene() }),
    );
    const s2 = selectionFor('44444444-4444-4444-8444-444444444444').selection;
    const r2 = await checkpointObserver(wrongPassage.owner, s2).refetch();
    expect(r2.isError).toBe(true);
    expect(r2.data).toBeUndefined();

    const obsolete = setup(
      () => (tag) => markedResponse(tag, { body: scene() }),
    );
    const s3 = selectionFor(fixtureIds.passageId, { value: false }).selection;
    const r3 = await checkpointObserver(obsolete.owner, s3).refetch();
    expect(r3.isError).toBe(true);
    expect(r3.data).toBeUndefined();

    for (const o of [wrongSeq, wrongPassage, obsolete]) {
      expect(getResourceGate(o.owner.queryClient, checkpointRef).refused).toBe(
        false,
      );
    }
  });

  it('non-404 failures do not latch refusal', async () => {
    const { owner } = setup(
      () => (tag) => markedResponse(tag, { status: 500 }),
    );
    const sel = selectionFor(fixtureIds.passageId).selection;
    expect((await checkpointObserver(owner, sel).refetch()).isError).toBe(true);
    expect((await historyObserver(owner).refetch()).isError).toBe(true);
    expect(getResourceGate(owner.queryClient, checkpointRef).refused).toBe(
      false,
    );
    expect(getResourceGate(owner.queryClient, chronologyRef).refused).toBe(
      false,
    );
  });
});
