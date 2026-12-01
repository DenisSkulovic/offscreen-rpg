import type { ReactNode } from 'react';
import { OwnerFenceContext, useWebOwner } from '@/src/shared/api/web-owner';
import { WEB_V1_OWNER_HEADER } from '@/src/shared/api/web-transport';
import { makeBoundOwner, markedResponse, playerRef } from '@/src/test/web-owner-fixture';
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
import { fixtureIds, makeStorySnapshot } from '@/src/test/story-fixtures';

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

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  server.resetHandlers();
  sessionStorage.clear();
});

afterAll(() => {
  server.close();
});

function renderBarePlay() {
  const { queryClient, fence } = newOwner();
  return { fence, ...render(
    <OwnerShell><QueryClientProvider client={queryClient}>
      <PlayScene viewerId="viewer-test" storyId={fixtureIds.storyId} />
    </QueryClientProvider></OwnerShell>,
  ) };
}

describe('PlayScene initial read recovery', () => {
  it('shows transient recovery for 503 without treating the story as deleted (negative)', async () => {
    const user = userEvent.setup();
    let gets = 0;
    let puts = 0;
    let allowSuccess = false;
    server.use(
      http.get(`/api/stories/${fixtureIds.storyId}`, () => {
        gets += 1;
        if (!allowSuccess) {
          return HttpResponse.json({ error: 'Unavailable' }, { status: 500 });
        }
        return HttpResponse.json(
          makeStorySnapshot({ title: 'Recovered scene' }),
        );
      }),
      http.put(`/api/stories/${fixtureIds.storyId}/*`, () => {
        puts += 1;
        return new HttpResponse(null, { status: 500 });
      }),
    );

    renderBarePlay();
    await waitFor(
      () => {
        expect(
          screen.getByRole('heading', { name: 'Temporary interruption' }),
        ).toBeInTheDocument();
      },
      { timeout: 4000 },
    );
    expect(screen.queryByText(/not exist/i)).not.toBeInTheDocument();

    allowSuccess = true;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Recovered scene' }),
      ).toBeInTheDocument();
    });
    expect(puts).toBe(0);
    expect(gets).toBeGreaterThanOrEqual(2);
  });

  it('shows sign-in for 401 and never auto-dispatches a command (negative)', async () => {
    let puts = 0;
    server.use(
      http.get(`/api/stories/${fixtureIds.storyId}`, () =>
        HttpResponse.json({ error: 'Unauthorized' }, { status: 401 }),
      ),
      http.put(`/api/stories/${fixtureIds.storyId}/*`, () => {
        puts += 1;
        return new HttpResponse(null, { status: 500 });
      }),
    );

    const { fence } = renderBarePlay();
    // 401 ends the owner (retired, neutral subtree); there is no domain sign-in copy.
    await waitFor(() => {
      expect(screen.getByTestId('owner-neutral')).toHaveTextContent('retired');
    });
    expect(fence.getState()).toBe('retired');
    expect(puts).toBe(0);
  });
});
