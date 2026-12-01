import type { ReactNode } from 'react';
import { renderHook, act } from '@testing-library/react';
import { deferred } from '@/src/test/web-owner-fixture';
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import { queryKeys } from '@/src/shared/api/query-keys';
import { readResolutionReceipt } from '@/src/shared/api/resolution-receipt-client';
import {
  captureResourceGate,
  issueResourceRead,
  observeResourceRefusal,
  type PlayAdmission,
} from '@/src/shared/api/resource-read-authority';
import { allocateStorySnapshotEpoch, peekStorySnapshotEpoch } from '@/src/shared/api/story-snapshot-write';
import { useResolutionCommand } from './use-resolution-command';
import { OwnerFenceContext, useWebOwner } from '@/src/shared/api/web-owner';
import { WEB_V1_OWNER_HEADER } from '@/src/shared/api/web-transport';
import { makeBoundOwner, markedResponse, playerRef, playerTag } from '@/src/test/web-owner-fixture';
import { delay } from 'msw';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import type { SnapshotCompletion } from '@/src/shared/api/story-snapshot-write';
import { ResolutionRecovery } from './resolution-recovery';
import { makeStorySnapshot, fixtureIds } from '@/src/test/story-fixtures';

/* ---- guarded-v1 test shim: explicit owner, one file-local fetch stub (NEXT-E1-11 T04) ---- */
type ShimReply = { status: number; body: unknown };
class HttpResponse {
  status: number;
  constructor(
    public body: unknown,
    init: { status?: number } = {},
  ) {
    this.status = init.status ?? 200;
  }
  static json(body: unknown, init: { status?: number } = {}): ShimReply {
    return { status: init.status ?? 200, body };
  }
  /** Lost response: the stub rejects like a network failure. */
  static error(): ShimReply {
    return { status: -1, body: null };
  }
}
type ShimCtx = {
  params: Record<string, string>;
  request: { url: string; json: () => Promise<unknown> };
};
type ShimResolver = (ctx: ShimCtx) => ShimReply | Promise<ShimReply>;
type ShimHandler = { method: string; re: RegExp; keys: string[]; resolve: ShimResolver };
let shimHandlers: ShimHandler[] = [];
const sent: Array<{ method: string; path: string; owner: string | null; body: unknown }> = [];
let serverTag: string | null = null;
function shimRoute(method: string) {
  return (path: string | RegExp, resolve: ShimResolver): ShimHandler => {
    if (path instanceof RegExp) {
      return {
        method,
        re: new RegExp(path.source.replace('\\/api\\/', '\\/api\\/web\\/v1\\/')),
        keys: [],
        resolve,
      };
    }
    const keys: string[] = [];
    const src = path
      .replace(/^\/api\//, '/api/web/v1/')
      .replace(/\*/g, '.*')
      .replace(/:([A-Za-z]+)/g, (_m, k: string) => {
        keys.push(k);
        return '([^/]+)';
      });
    return { method, re: new RegExp(`^${src}$`), keys, resolve };
  };
}
const http = { get: shimRoute('GET'), put: shimRoute('PUT'), post: shimRoute('POST') };
const server = {
  listen(_options?: unknown) {},
  close() {
    vi.unstubAllGlobals();
  },
  resetHandlers() {
    shimHandlers = [];
    sent.length = 0;
    serverTag = null;
  },
  use(...added: ShimHandler[]) {
    shimHandlers = [...added, ...shimHandlers];
  },
};
let ownerNow = makeBoundOwner(playerRef('a'));
/** Fresh bound owner (fence + associated QueryClient); the stub verifies the outgoing tag. */
function newOwner(seed = 'a') {
  ownerNow = makeBoundOwner(playerRef(seed));
  installShimFetch();
  return ownerNow;
}
/** Mirrors the keyed shell: private children mount only while the owner is active. */
function ActiveOnly({ children }: { children: ReactNode }) {
  const owner = useWebOwner();
  return owner.state === 'active' ? <>{children}</> : <p data-testid="owner-neutral">{owner.state}</p>;
}
function OwnerShell({ children }: { children: ReactNode }) {
  return (
    <OwnerFenceContext.Provider value={ownerNow.fence}>
      <ActiveOnly>{children}</ActiveOnly>
    </OwnerFenceContext.Provider>
  );
}
function installShimFetch() {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    const owner = new Headers(init?.headers).get(WEB_V1_OWNER_HEADER);
    const text = typeof init?.body === 'string' ? init.body : null;
    sent.push({
      method,
      path: url.pathname,
      owner,
      body: text === null ? null : JSON.parse(text),
    });
    const tag = serverTag ?? ownerNow.capture.ref.tag;
    // A stale tag at the server never reaches a handler: no effect, owner-changed refusal.
    if (owner !== tag) {
      return markedResponse(tag, { status: 409, body: { code: 'web_owner_changed' } });
    }
    const handler = shimHandlers.find((h) => h.method === method && h.re.test(url.pathname));
    if (!handler) throw new Error(`unhandled guarded request ${method} ${url.pathname}`);
    const match = handler.re.exec(url.pathname)!;
    const params = Object.fromEntries(handler.keys.map((k, i) => [k, match[i + 1]!]));
    const reply = await handler.resolve({
      params,
      request: { url: url.href, json: async () => (text ? JSON.parse(text) : null) },
    });
    if (reply.status === -1) throw new TypeError('network error');
    return markedResponse(tag, { status: reply.status, body: reply.body });
  });
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  server.resetHandlers();
});

afterAll(() => {
  server.close();
});

function renderRecovery(story: ReturnType<typeof makeStorySnapshot>, onSnapshot: (c: SnapshotCompletion) => void) {
  const { queryClient } = newOwner();
  return render(
    <OwnerShell>
      <QueryClientProvider client={queryClient}>
        <ResolutionRecovery story={story} onSnapshot={onSnapshot} />
      </QueryClientProvider>
    </OwnerShell>,
  );
}

describe('ResolutionRecovery', () => {
  it('refreshes the saved scene after a deferred GET (normal)', async () => {
    const user = userEvent.setup();
    const onSnapshot = vi.fn();
    const pending = makeStorySnapshot({
      canRespond: false,
      resolution: {
        state: 'uncertain',
        evidence: 'committed',
        version: 1,
        canRetry: false,
        blocker: { kind: 'usage-uncertain', recovery: 'refresh' },
      },
      interaction: null,
    });
    const refreshed = makeStorySnapshot({
      viewVersion: 9,
      title: 'Reconciled scene',
      canRespond: true,
      resolution: null,
    });

    server.use(
      http.get(`/api/stories/${fixtureIds.storyId}`, async () => {
        await delay(40);
        return HttpResponse.json(refreshed);
      }),
    );

    renderRecovery(pending, onSnapshot);

    await user.click(
      screen.getByRole('button', { name: 'Refresh saved state' }),
    );

    await waitFor(() => {
      expect(onSnapshot).toHaveBeenCalledWith(
        expect.objectContaining({
          requestEpoch: 1,
          snapshot: expect.objectContaining({
            viewVersion: 9,
            current: expect.objectContaining({
              content: expect.objectContaining({ title: 'Reconciled scene' }),
            }),
          }),
        }),
      );
    });
    expect(
      screen.queryByText(/Could not confirm the request/i),
    ).not.toBeInTheDocument();
  });

  it('shows recovery status when refresh fails (negative transport)', async () => {
    const user = userEvent.setup();
    const onSnapshot = vi.fn();
    const pending = makeStorySnapshot({
      canRespond: false,
      resolution: {
        state: 'failed',
        evidence: 'committed',
        version: 1,
        canRetry: true,
        blocker: { kind: 'generation', recovery: 'retry' },
      },
      interaction: null,
    });

    server.use(
      http.get(`/api/stories/${fixtureIds.storyId}`, () =>
        HttpResponse.json({ error: 'Unavailable' }, { status: 500 }),
      ),
    );

    renderRecovery(pending, onSnapshot);
    await user.click(
      screen.getByRole('button', { name: 'Refresh saved state' }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent(
      /Could not confirm the request/i,
    );
    expect(onSnapshot).not.toHaveBeenCalled();
  });
});

describe('ResolutionRecovery owner races (NEXT-E1-11)', () => {
  const pendingStory = () =>
    makeStorySnapshot({
      canRespond: false,
      resolution: {
        state: 'failed',
        evidence: 'committed',
        version: 1,
        canRetry: true,
        blocker: { kind: 'generation', recovery: 'retry' },
      },
      interaction: null,
    });

  it('allocates a fresh epoch for each recovery GET under its own capture', async () => {
    const user = userEvent.setup();
    const onSnapshot = vi.fn();
    server.use(
      http.get(`/api/stories/${fixtureIds.storyId}`, () =>
        HttpResponse.json(makeStorySnapshot({ viewVersion: 9 })),
      ),
    );
    renderRecovery(pendingStory(), onSnapshot);
    const refresh = screen.getByRole('button', { name: 'Refresh saved state' });
    await user.click(refresh);
    await waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
    await user.click(refresh);
    await waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(2));
    const [first, second] = onSnapshot.mock.calls.map((c) => c[0] as SnapshotCompletion);
    expect(first!.requestEpoch).toBe(1);
    expect(second!.requestEpoch).toBe(2);
    expect(first!.capture.fence).toBe(ownerNow.fence);
  });

  it('stale success after the owner ends gives no completion and no feedback (negative)', async () => {
    const user = userEvent.setup();
    const onSnapshot = vi.fn();
    server.use(
      http.get(`/api/stories/${fixtureIds.storyId}`, async () => {
        await delay(60);
        return HttpResponse.json(makeStorySnapshot({ viewVersion: 9 }));
      }),
    );
    renderRecovery(pendingStory(), onSnapshot);
    await user.click(screen.getByRole('button', { name: 'Refresh saved state' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    ownerNow.fence.retire();
    await new Promise((r) => setTimeout(r, 200));
    expect(onSnapshot).not.toHaveBeenCalled();
    expect(screen.queryByText(/Could not confirm the request/i)).not.toBeInTheDocument();
  });

  it('stale tag at the server prevents the retry effect and any completion (negative)', async () => {
    const user = userEvent.setup();
    const onSnapshot = vi.fn();
    let retryHandled = 0;
    server.use(
      http.put(`/api/stories/${fixtureIds.storyId}/retries/:retryId`, () => {
        retryHandled += 1;
        return HttpResponse.json(makeStorySnapshot());
      }),
    );
    renderRecovery(pendingStory(), onSnapshot);
    serverTag = playerTag('b'); // the cookie now names B; this page still holds A
    await user.click(screen.getByRole('button', { name: 'Retry this intention' }));
    await waitFor(() => expect(ownerNow.fence.getState()).toBe('retired'));
    expect(sent[0]?.owner).toBe(ownerNow.capture.ref.tag);
    expect(retryHandled).toBe(0);
    expect(onSnapshot).not.toHaveBeenCalled();
  });
});

describe('Receipt-only observation (NEXT-E1-15 D3)', () => {
  const viewer = 'viewer-receipt';
  const operationId = '44444444-4444-4444-8444-444444444444';
  const snapKey = () => queryKeys.storySnapshot(viewer, fixtureIds.storyId);

  it('a receipt read allocates no snapshot epoch and writes no snapshot cache (negative)', async () => {
    const { queryClient, capture } = newOwner();
    const seeded = makeStorySnapshot();
    queryClient.setQueryData(snapKey(), seeded);
    server.use(
      http.get(`/api/stories/${fixtureIds.storyId}/resolutions/:op/receipt`, () =>
        HttpResponse.json({ error: 'nf' }, { status: 404 }),
      ),
    );
    const read = await readResolutionReceipt(capture, fixtureIds.storyId, operationId);
    expect(read.kind).toBe('not_found');
    expect(sent.map((r) => r.method + ' ' + r.path)).toEqual([
      `GET /api/web/v1/stories/${fixtureIds.storyId}/resolutions/${operationId}/receipt`,
    ]);
    expect(allocateStorySnapshotEpoch(queryClient, capture)).toBe(1);
    expect(peekStorySnapshotEpoch(queryClient, viewer, fixtureIds.storyId)).toBe(0);
    expect(queryClient.getQueryData(snapKey())).toBe(seeded);
  });

  it('recovery receipt issues no epoch; only the snapshot GET allocates and writes (control)', async () => {
    const { queryClient, capture } = newOwner();
    const seeded = makeStorySnapshot();
    queryClient.setQueryData(snapKey(), seeded);
    const gate = deferred<void>();
    const body = {
      expectedRevision: 1,
      submission: { interactionId: fixtureIds.interactionId, answer: { kind: 'choice.v1', optionId: 'walk' } },
    };
    sessionStorage.setItem(
      `offscreen:resolution-intent:v1:${viewer}:${fixtureIds.storyId}`,
      JSON.stringify({
        version: 1,
        kind: 'resolution',
        viewerId: viewer,
        storyId: fixtureIds.storyId,
        operationId,
        endpoint: `/api/stories/${fixtureIds.storyId}/resolutions/${operationId}`,
        body,
        requestDigest: 'ab'.repeat(32),
        createdAt: Date.now(),
      }),
    );
    server.use(
      http.get(`/api/stories/${fixtureIds.storyId}/resolutions/:op/receipt`, () =>
        HttpResponse.json({ error: 'nf' }, { status: 404 }),
      ),
      http.get(`/api/stories/${fixtureIds.storyId}`, async () => {
        await gate.promise;
        return HttpResponse.json(makeStorySnapshot({ viewVersion: 9 }));
      }),
    );
    const wrapper = ({ children }: { children: ReactNode }) => (
      <OwnerShell>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </OwnerShell>
    );
    const { result } = renderHook(
      () => useResolutionCommand({ viewerId: viewer, storyId: fixtureIds.storyId }),
      { wrapper },
    );
    await waitFor(() => expect(sent.filter((r) => r.path.endsWith('/receipt'))).toHaveLength(1));
    await waitFor(() => expect(sent).toHaveLength(2));
    // Receipt settled, snapshot GET still pending: nothing written, exactly one epoch issued (the GET's).
    expect(queryClient.getQueryData(snapKey())).toBe(seeded);
    expect(peekStorySnapshotEpoch(queryClient, viewer, fixtureIds.storyId)).toBe(0);
    expect(allocateStorySnapshotEpoch(queryClient, capture)).toBe(2);
    gate.resolve();
    await waitFor(() => expect(result.current.intentStatus).toBe('blocked'));
    expect(peekStorySnapshotEpoch(queryClient, viewer, fixtureIds.storyId)).toBe(1);
    expect(queryClient.getQueryData<StorySnapshot>(snapKey())?.viewVersion).toBe(9);
  });
});

describe('ResolutionRecovery custody (PX-E1-06 T01)', () => {
  const retryable = () =>
    makeStorySnapshot({
      canRespond: false,
      resolution: {
        state: 'failed',
        evidence: 'committed',
        version: 1,
        canRetry: true,
        blocker: { kind: 'generation', recovery: 'retry' },
      },
      interaction: null,
    });
  const ref = { viewerId: 'viewer-r', storyId: fixtureIds.storyId, kind: 'snapshot' } as const;
  function renderGated(onSnapshot: (c: SnapshotCompletion) => void) {
    const { queryClient, capture } = newOwner();
    const admission: PlayAdmission = {
      root: captureResourceGate(queryClient, ref, capture),
      isCurrentMode: () => true,
    };
    const view = render(
      <OwnerShell>
        <QueryClientProvider client={queryClient}>
          <ResolutionRecovery story={retryable()} onSnapshot={onSnapshot} viewerId="viewer-r" admission={admission} />
        </QueryClientProvider>
      </OwnerShell>,
    );
    return { queryClient, capture, ...view };
  }

  it('duplicate same-tick retry sends one PUT, then a deliberate retry reuses the same id', async () => {
    const onSnapshot = vi.fn();
    const hold = deferred<void>();
    let n = 0;
    server.use(
      http.put(`/api/stories/${fixtureIds.storyId}/retries/:retryId`, async () => {
        n += 1;
        if (n === 1) {
          await hold.promise;
          return HttpResponse.json({ error: 'x' }, { status: 429 });
        }
        return HttpResponse.json(makeStorySnapshot({ viewVersion: 9 }));
      }),
    );
    renderGated(onSnapshot);
    const retry = screen.getByRole('button', { name: 'Retry this intention' });
    act(() => {
      retry.click();
      retry.click();
    });
    await waitFor(() => expect(sent).toHaveLength(1));
    hold.resolve();
    expect(await screen.findByRole('status')).toHaveTextContent(/Could not confirm/i);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry this intention' }));
    await waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
    expect(sent.map((r) => r.path)).toHaveLength(2);
    expect(sent[1]!.path).toBe(sent[0]!.path);
  });

  it('a retry after the root gate refuses sends nothing (negative)', async () => {
    const onSnapshot = vi.fn();
    const { queryClient, capture } = renderGated(onSnapshot);
    observeResourceRefusal(queryClient, issueResourceRead(queryClient, ref, capture));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry this intention' }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Refresh saved state' }));
    expect(sent).toHaveLength(0);
    expect(onSnapshot).not.toHaveBeenCalled();
  });

  it('a late retry success after refusal gives no snapshot and keeps the retry id (negative)', async () => {
    const onSnapshot = vi.fn();
    const hold = deferred<void>();
    server.use(
      http.put(`/api/stories/${fixtureIds.storyId}/retries/:retryId`, async () => {
        await hold.promise;
        return HttpResponse.json(makeStorySnapshot({ viewVersion: 9 }));
      }),
    );
    const { queryClient, capture } = renderGated(onSnapshot);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry this intention' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    observeResourceRefusal(queryClient, issueResourceRead(queryClient, ref, capture));
    hold.resolve();
    await new Promise((r) => setTimeout(r, 100));
    expect(onSnapshot).not.toHaveBeenCalled();
    expect(screen.queryByText(/Could not confirm/i)).not.toBeInTheDocument();
  });
});
