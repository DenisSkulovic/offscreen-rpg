import type { ReactNode } from 'react';
import { renderHook, act } from '@testing-library/react';
import { deferred } from '@/src/test/web-owner-fixture';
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
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import { makeStorySnapshot, fixtureIds } from '@/src/test/story-fixtures';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/api/query-keys';

const digestGate = {
  delayMs: 0,
};

vi.mock('@/src/shared/api/canonical-digest', () => ({
  digestResolutionRequest: async () => {
    if (digestGate.delayMs > 0) {
      await delay(digestGate.delayMs);
    }
    return 'ab'.repeat(32);
  },
}));

vi.mock('@/src/features/session/session-refresh', () => ({
  SessionRefresh: () => null,
}));
vi.mock('./history', () => ({
  useStoryHistoryCustody: () => ({}),
  StoryHistoryContent: () => null,
}));
vi.mock('./campaign-settings', () => ({
  useCampaignSettingsCustody: () => ({}),
  CampaignSettingsContent: () => null,
}));
vi.mock('./ui/campaign-play', () => ({
  CampaignPlayContent: () => null,
  CampaignCommandFeedback: () => null,
}));
vi.mock('@/src/shared/api/story-update-stream', () => ({
  openStoryUpdateStream: () => ({ close() {} }),
  setStoryUpdateEventSourceFactoryForTests: () => undefined,
}));

import { PlayScene } from './view';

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

function renderWithStoryQuery(
  ui: (args: { viewerId: string; storyId: string }) => ReactNode,
  story: StorySnapshot,
  viewerId = 'viewer-test',
) {
  const { queryClient } = newOwner();
  queryClient.setQueryData(queryKeys.storySnapshot(viewerId, story.id), story);
  return {
    queryClient,
    element: (
      <OwnerShell>
        <QueryClientProvider client={queryClient}>{ui({ viewerId, storyId: story.id })}</QueryClientProvider>
      </OwnerShell>
    ),
  };
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  server.resetHandlers();
  sessionStorage.clear();
  digestGate.delayMs = 0;
});

afterAll(() => {
  server.close();
});

describe('Play resolution double-submit guard', () => {
  it('keeps one operation identity across rapid double click before digest settles (negative)', async () => {
    const user = userEvent.setup();
    const initial = makeStorySnapshot();
    const operationIds: string[] = [];
    digestGate.delayMs = 80;

    server.use(
      http.put(
        `/api/stories/${fixtureIds.storyId}/resolutions/:operationId`,
        async ({ params }) => {
          operationIds.push(String(params.operationId));
          await delay(20);
          return HttpResponse.json(
            makeStorySnapshot({
              viewVersion: 4,
              revision: 4,
              canRespond: false,
              title: 'Choice accepted',
              resolution: {
                state: 'pending',
                evidence: 'committed',
                version: 1,
              },
              interaction: null,
            }),
          );
        },
      ),
    );

    const { element } = renderWithStoryQuery(
      ({ viewerId, storyId }) => (
        <PlayScene viewerId={viewerId} storyId={storyId} />
      ),
      initial,
    );
    render(element);

    const choice = screen.getByRole('button', { name: 'Walk the gate road' });
    await user.click(choice);
    await user.click(choice);

    await waitFor(() => {
      expect(operationIds.length).toBeGreaterThanOrEqual(1);
    });
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Choice accepted' }),
      ).toBeInTheDocument();
    });
    expect(operationIds).toHaveLength(1);
  });
});

const pointerKey = `offscreen:resolution-intent:v1:viewer-test:${fixtureIds.storyId}`;
const resolutionPut = () => sent.filter((r) => r.method === 'PUT');

describe('Play resolution owner races (NEXT-E1-11)', () => {
  it('owner changes to B while A is hashing: no dispatch and no pointer save (negative)', async () => {
    const user = userEvent.setup();
    digestGate.delayMs = 80;
    let handled = 0;
    server.use(
      http.put(`/api/stories/${fixtureIds.storyId}/resolutions/:operationId`, () => {
        handled += 1;
        return HttpResponse.json(makeStorySnapshot());
      }),
    );
    const { element } = renderWithStoryQuery(
      ({ viewerId, storyId }) => <PlayScene viewerId={viewerId} storyId={storyId} />,
      makeStorySnapshot(),
    );
    render(element);
    await user.click(screen.getByRole('button', { name: 'Walk the gate road' }));
    ownerNow.fence.retire(); // cookie moved to B before the digest settled
    await new Promise((r) => setTimeout(r, 250));
    expect(resolutionPut()).toHaveLength(0);
    expect(handled).toBe(0);
    expect(sessionStorage.getItem(pointerKey)).toBeNull();
  });

  it('stale tag at the server prevents the effect and the old callback leaves B pointer alone (negative)', async () => {
    const user = userEvent.setup();
    let handled = 0;
    server.use(
      http.put(`/api/stories/${fixtureIds.storyId}/resolutions/:operationId`, () => {
        handled += 1;
        return HttpResponse.json(makeStorySnapshot());
      }),
    );
    const { element, queryClient } = renderWithStoryQuery(
      ({ viewerId, storyId }) => <PlayScene viewerId={viewerId} storyId={storyId} />,
      makeStorySnapshot(),
    );
    render(element);
    serverTag = playerTag('b');
    await user.click(screen.getByRole('button', { name: 'Walk the gate road' }));
    await waitFor(() => expect(ownerNow.fence.getState()).toBe('retired'));
    const own = resolutionPut()[0];
    expect(own?.owner).toBe(playerTag('a'));
    expect(handled).toBe(0);
    // B's pointer written after A ended must survive A's late callbacks.
    const bPointer = JSON.stringify({
      version: 1,
      kind: 'resolution',
      viewerId: 'viewer-test',
      storyId: fixtureIds.storyId,
      operationId: '33333333-3333-4333-8333-333333333333',
      endpoint: `/api/stories/${fixtureIds.storyId}/resolutions/33333333-3333-4333-8333-333333333333`,
      body: { expectedRevision: 1, submission: {} },
      requestDigest: 'cd'.repeat(32),
      createdAt: Date.now(),
    });
    sessionStorage.setItem(pointerKey, bPointer);
    await new Promise((r) => setTimeout(r, 150));
    expect(sessionStorage.getItem(pointerKey)).toBe(bPointer);
    expect(queryClient.isMutating()).toBe(0);
  });
});

describe('Play resolution domain-409 epoch custody (NEXT-E1-15 D1)', () => {
  const choice = {
    expectedRevision: 1,
    interactionId: fixtureIds.interactionId,
    optionId: 'walk',
  };
  function mountHook() {
    const { queryClient } = newOwner();
    queryClient.setQueryData(queryKeys.storySnapshot('viewer-test', fixtureIds.storyId), makeStorySnapshot());
    const wrapper = ({ children }: { children: ReactNode }) => (
      <OwnerShell>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </OwnerShell>
    );
    const view = renderHook(
      () => useResolutionCommand({ viewerId: 'viewer-test', storyId: fixtureIds.storyId }),
      { wrapper },
    );
    return { queryClient, ...view };
  }
  const probe = (queryClient: Parameters<typeof allocateStorySnapshotEpoch>[0]) =>
    allocateStorySnapshotEpoch(queryClient, ownerNow.fence.capture());

  it('domain 409 issues its own GET epoch under the original capture and writes with it', async () => {
    const gate = deferred<void>();
    server.use(
      http.put(`/api/stories/${fixtureIds.storyId}/resolutions/:operationId`, () =>
        HttpResponse.json({ code: 'revision_conflict' }, { status: 409 }),
      ),
      http.get(`/api/stories/${fixtureIds.storyId}`, async () => {
        await gate.promise;
        return HttpResponse.json(makeStorySnapshot({ viewVersion: 9 }));
      }),
    );
    const { queryClient, result } = mountHook();
    await act(async () => {
      await result.current.submitChoice(choice);
    });
    await waitFor(() => expect(sent.map((r) => r.method)).toEqual(['PUT', 'GET']));
    // Epoch 1 went to the PUT, epoch 2 to the conflict GET: the next allocation is 3.
    expect(probe(queryClient)).toBe(3);
    expect(peekStorySnapshotEpoch(queryClient, 'viewer-test', fixtureIds.storyId)).toBe(0);
    gate.resolve();
    await waitFor(() => expect(result.current.intentStatus).toBe('conflict'));
    // The write used the conflict GET's own epoch (2), not the PUT's (1) or a completion-time one.
    expect(peekStorySnapshotEpoch(queryClient, 'viewer-test', fixtureIds.storyId)).toBe(2);
    expect(probe(queryClient)).toBe(4);
    expect(sent.every((r) => r.owner === ownerNow.capture.ref.tag)).toBe(true);
  });

  it('domain 409 GET finishing after suspend/reactivate neither writes nor allocates (negative)', async () => {
    const gate = deferred<void>();
    server.use(
      http.put(`/api/stories/${fixtureIds.storyId}/resolutions/:operationId`, () =>
        HttpResponse.json({ code: 'revision_conflict' }, { status: 409 }),
      ),
      http.get(`/api/stories/${fixtureIds.storyId}`, async () => {
        await gate.promise;
        return HttpResponse.json(makeStorySnapshot({ viewVersion: 9 }));
      }),
    );
    const { queryClient, result } = mountHook();
    await act(async () => {
      await result.current.submitChoice(choice);
    });
    await waitFor(() => expect(sent.map((r) => r.method)).toEqual(['PUT', 'GET']));
    act(() => {
      ownerNow.fence.suspend();
      ownerNow.fence.resumeSame(ownerNow.capture.ref.tag);
    });
    gate.resolve();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(result.current.intentStatus).not.toBe('conflict');
    expect(peekStorySnapshotEpoch(queryClient, 'viewer-test', fixtureIds.storyId)).toBe(0);
    expect(sent).toHaveLength(2);
    // Only the PUT (1) and the GET (2) were ever issued.
    expect(probe(queryClient)).toBe(3);
  });

  it('owner-mismatch 409 (web_owner_changed) never enters domain recovery (negative)', async () => {
    let getHandled = 0;
    server.use(
      http.put(`/api/stories/${fixtureIds.storyId}/resolutions/:operationId`, () =>
        HttpResponse.json(makeStorySnapshot()),
      ),
      http.get(`/api/stories/${fixtureIds.storyId}`, () => {
        getHandled += 1;
        return HttpResponse.json(makeStorySnapshot({ viewVersion: 9 }));
      }),
    );
    const { queryClient, result } = mountHook();
    serverTag = playerTag('b');
    await act(async () => {
      await result.current.submitChoice(choice);
    });
    await waitFor(() => expect(ownerNow.fence.getState()).toBe('retired'));
    expect(sent.map((r) => r.method)).toEqual(['PUT']);
    expect(getHandled).toBe(0);
    expect(result.current.intentStatus).not.toBe('conflict');
    expect(peekStorySnapshotEpoch(queryClient, 'viewer-test', fixtureIds.storyId)).toBe(0);
    expect(
      queryClient.getQueryData<StorySnapshot>(queryKeys.storySnapshot('viewer-test', fixtureIds.storyId))?.viewVersion,
    ).toBe(makeStorySnapshot().viewVersion);
  });
});
