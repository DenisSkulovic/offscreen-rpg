import type { ReactNode } from 'react';
import { OwnerFenceContext, useWebOwner } from '@/src/shared/api/web-owner';
import { WEB_V1_OWNER_HEADER } from '@/src/shared/api/web-transport';
import { delay } from 'msw';
import { makeBoundOwner, markedResponse, playerRef } from '@/src/test/web-owner-fixture';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { captureResourceGate } from '@/src/shared/api/resource-read-authority';
import { historicalSceneSchema } from '@offscreen/story-interface/stories';
import { makeCampaign } from '@/src/test/campaign-fixtures';
import { fixtureIds } from '@/src/test/story-fixtures';
import {
  StoryHistoryContent,
  StoryHistoryView,
  useStoryHistoryCustody,
} from './history';
import { createHash } from 'node:crypto';
import { historicalForkStoryId } from './historical-fork-story-id';

function historicalForkStoryIdSync(sourceStoryId: string, sequence: number) {
  const bytes = createHash('sha256')
    .update(`offscreen:fork-story:${sourceStoryId}:${sequence}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const viewerId = 'viewer-fork-history';
const storyId = fixtureIds.storyId;
const passage37 = '77777777-7777-4777-8777-777777777777';
const passage80 = '88888888-8888-4888-8888-888888888888';
const choice37Label = 'Hail the harbormaster';
const commitment37Label = 'Ten-hour passage east';

const push = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push,
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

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

beforeEach(() => {
  push.mockReset();
  server.use(
    http.get(/\/api\/stories\/[^/]+\/scenes\/\d+$/, () =>
      HttpResponse.json({ code: 'not_found' }, { status: 404 }),
    ),
  );
});

afterEach(() => {
  server.resetHandlers();
});

afterAll(() => {
  server.close();
});

function makeScene37Historical() {
  const campaign = makeCampaign({ activity: 'running-contribution' });
  return historicalSceneSchema.parse({
    id: storyId,
    revision: 80,
    viewVersion: 3,
    canRespond: false,
    items: [{ key: 'lantern', label: 'Salt lantern', holderKey: 'player' }],
    decision: null,
    waiting: null,
    lineage: null,
    campaign: {
      ...campaign,
      commitments: [
        {
          id: '99999999-9999-4999-8999-999999999991',
          label: commitment37Label,
          state: 'running',
          boundariesSettled: 0,
          revision: 1,
          completionPending: false,
          progress: {
            kind: 'contribution',
            label: 'Hours under sail',
            earned: 2,
            required: 10,
          },
          dueAt: '2026-11-13T12:00:00.000Z',
          estimatedCompletionAt: '2026-11-13T22:00:00.000Z',
          resolvedGameSeconds: 0,
          settingsRevision: 1,
        },
      ],
    },
    current: {
      id: passage37,
      content: {
        version: 1,
        title: 'Quay at dusk',
        paragraphs: ['You stand on the quay at dusk while rigging groans.'],
      },
      interaction: {
        id: fixtureIds.interactionId,
        specification: {
          kind: 'choice.v1',
          prompt: 'What now?',
          options: [{ id: 'hail', label: choice37Label }],
        },
      },
    },
    resolution: null,
    asOfSequence: 37,
    checkpointHash: 'a'.repeat(64),
    canon: { rootHash: null, rootRevision: 0 },
  });
}

function renderHistory() {
  const queryClient = newOwner().queryClient;
  return render(
    <OwnerShell><QueryClientProvider client={queryClient}>
      <StoryHistoryView viewerId={viewerId} storyId={storyId} />
    </QueryClientProvider></OwnerShell>,
  );
}

describe('historical scene fork panel', () => {
  it('forks scene 37 without leaking scene 80 and navigates once', async () => {
    const user = userEvent.setup();
    const stableId = historicalForkStoryIdSync(storyId, 37);
    expect(await historicalForkStoryId(storyId, 37)).toBe(stableId);

    let putCalls = 0;
    server.use(
      http.get(`/api/stories/${storyId}/history`, () =>
        HttpResponse.json({
          items: [
            {
              id: passage80,
              sequence: 80,
              content: {
                version: 1,
                title: 'Later bell',
                paragraphs: ['The later bell echoes across the bay.'],
              },
            },
            {
              id: passage37,
              sequence: 37,
              content: {
                version: 1,
                title: 'Quay at dusk',
                paragraphs: ['You stand on the quay at dusk while rigging groans.'],
              },
            },
          ],
          nextBefore: null,
        }),
      ),
      http.get(`/api/stories/${storyId}/scenes/37`, () =>
        HttpResponse.json(makeScene37Historical()),
      ),
      http.get(`/api/stories/${storyId}/scenes/80`, () =>
        HttpResponse.json({
          ...makeScene37Historical(),
          asOfSequence: 80,
          current: {
            id: passage80,
            content: {
              version: 1,
              title: 'Later bell',
              paragraphs: ['The later bell echoes across the bay.'],
            },
            interaction: null,
          },
        }),
      ),
      http.put(`/api/stories/${storyId}/forks/${stableId}`, async ({ request }) => {
        putCalls += 1;
        const body = (await request.json()) as {
          expectedRevision: number;
          sourcePassageId?: string;
        };
        expect(body.expectedRevision).toBe(37);
        expect(body.sourcePassageId).toBe(passage37);
        return HttpResponse.json({
          id: stableId,
          revision: 1,
          viewVersion: 1,
          canRespond: true,
          items: [],
          decision: null,
          waiting: null,
          lineage: {
            sourceStoryId: storyId,
            sourcePassageId: passage37,
            sourceSequence: 37,
          },
          current: {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            content: {
              version: 1,
              title: 'Child opening',
              paragraphs: ['The fork begins.'],
            },
            interaction: null,
          },
          resolution: null,
        });
      }),
    );

    renderHistory();
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /37\. Quay at dusk/ }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /80\. Later bell/ }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /37\. Quay at dusk/ }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '37. Quay at dusk' })).toBeInTheDocument();
    });

    const forkPanel = await screen.findByTestId('historical-fork-panel');
    expect(within(forkPanel).getByText(choice37Label)).toBeInTheDocument();
    expect(within(forkPanel).getByText(commitment37Label)).toBeInTheDocument();
    expect(within(forkPanel).queryByText(/later bell/i)).not.toBeInTheDocument();

    const forkButton = within(forkPanel).getByRole('button', {
      name: 'Fork from this scene',
    });
    await waitFor(() => {
      expect(forkButton).toBeEnabled();
    });

    await user.click(forkButton);
    await waitFor(() => {
      expect(putCalls).toBe(1);
      expect(push).toHaveBeenCalledWith(`/play/${stableId}`);
    });

    await user.click(forkButton);
    expect(putCalls).toBe(1);
  });

  it('does not offer a fork when the historical scene request fails', async () => {
    const user = userEvent.setup();
    let putCalls = 0;
    server.use(
      http.get(`/api/stories/${storyId}/history`, () =>
        HttpResponse.json({
          items: [
            {
              id: passage37,
              sequence: 37,
              content: {
                version: 1,
                title: 'Quay at dusk',
                paragraphs: ['You stand on the quay at dusk.'],
              },
            },
          ],
          nextBefore: null,
        }),
      ),
      http.get(`/api/stories/${storyId}/scenes/37`, () =>
        HttpResponse.json({ code: 'not_found' }, { status: 404 }),
      ),
      http.put(`/api/stories/${storyId}/forks/${historicalForkStoryIdSync(storyId, 37)}`, () => {
        putCalls += 1;
        return HttpResponse.json({});
      }),
    );

    renderHistory();
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await user.click(screen.getByRole('button', { name: /37\. Quay at dusk/ }));
    // A domain 404 is a checkpoint refusal: exact Check, no checkpoint actions.
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Check saved scene' }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('You stand on the quay at dusk.')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Fork from this scene' }),
    ).not.toBeInTheDocument();
    expect(putCalls).toBe(0);
  });
});
describe('historical fork owner race (NEXT-E1-11)', () => {
  it('a fork that completes after the owner ended does not navigate (negative)', async () => {
    const user = userEvent.setup();
    const stableId = historicalForkStoryIdSync(storyId, 37);
    let puts = 0;
    server.use(
      http.get(`/api/stories/${storyId}/history`, () =>
        HttpResponse.json({
          items: [
            {
              id: passage37,
              sequence: 37,
              content: { version: 1, title: 'Quay at dusk', paragraphs: ['You stand on the quay.'] },
            },
          ],
          nextBefore: null,
        }),
      ),
      http.get(`/api/stories/${storyId}/scenes/37`, () => HttpResponse.json(makeScene37Historical())),
      http.put(`/api/stories/${storyId}/forks/${stableId}`, async () => {
        puts += 1;
        await delay(80);
        return HttpResponse.json({
          id: stableId,
          revision: 1,
          viewVersion: 1,
          canRespond: true,
          items: [],
          decision: null,
          waiting: null,
          lineage: { sourceStoryId: storyId, sourcePassageId: passage37, sourceSequence: 37 },
          current: {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            content: { version: 1, title: 'Child opening', paragraphs: ['The fork begins.'] },
            interaction: null,
          },
          resolution: null,
        });
      }),
    );
    renderHistory();
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await user.click(await screen.findByRole('button', { name: /37\. Quay at dusk/ }));
    const forkButton = await screen.findByRole('button', { name: 'Fork from this scene' });
    await waitFor(() => expect(forkButton).toBeEnabled());
    await user.click(forkButton);
    await waitFor(() => expect(puts).toBe(1));
    ownerNow.fence.suspend(); // owner replaced while the fork is in flight
    await new Promise((r) => setTimeout(r, 250));
    expect(push).not.toHaveBeenCalled();
    expect(puts).toBe(1);
  });
});

/* ---- renewed explicit handoff (PX-E1-07 T02/T03) ---- */

const modeNow = { current: true };

function ExplicitJournal({ selectOther }: { selectOther: boolean }) {
  const queryClient = useQueryClient();
  const owner = useWebOwner();
  const custody = useStoryHistoryCustody(viewerId, storyId);
  const root = captureResourceGate(
    queryClient,
    { viewerId, storyId, kind: 'snapshot' },
    owner.renderCapture,
  );
  return (
    <>
      {selectOther ? (
        <button
          type="button"
          onClick={() => custody.select({ id: passage80, sequence: 80 })}
        >
          switch selection
        </button>
      ) : null}
      <StoryHistoryContent
        viewerId={viewerId}
        storyId={storyId}
        custody={custody}
        admission={{ root, isCurrentMode: () => modeNow.current }}
      />
    </>
  );
}

function renderExplicit() {
  modeNow.current = true;
  const queryClient = newOwner().queryClient;
  return render(
    <OwnerShell>
      <QueryClientProvider client={queryClient}>
        <ExplicitJournal selectOther />
      </QueryClientProvider>
    </OwnerShell>,
  );
}

function childSnapshot(id: string) {
  return {
    id,
    revision: 1,
    viewVersion: 1,
    canRespond: true,
    items: [],
    decision: null,
    waiting: null,
    lineage: { sourceStoryId: storyId, sourcePassageId: passage37, sourceSequence: 37 },
    current: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      content: { version: 1, title: 'Child opening', paragraphs: ['The fork begins.'] },
      interaction: null,
    },
    resolution: null,
  };
}

function useExplicitFixtures(putReply: () => Promise<ShimReply> | ShimReply) {
  const stableId = historicalForkStoryIdSync(storyId, 37);
  const puts = { count: 0 };
  server.use(
    http.get(`/api/stories/${storyId}/history`, () =>
      HttpResponse.json({
        items: [
          {
            id: passage80,
            sequence: 80,
            content: { version: 1, title: 'Later bell', paragraphs: ['Later.'] },
          },
          {
            id: passage37,
            sequence: 37,
            content: { version: 1, title: 'Quay at dusk', paragraphs: ['You stand on the quay.'] },
          },
        ],
        nextBefore: null,
      }),
    ),
    http.get(`/api/stories/${storyId}/scenes/37`, () => HttpResponse.json(makeScene37Historical())),
    http.put(`/api/stories/${storyId}/forks/${stableId}`, async () => {
      puts.count += 1;
      return putReply();
    }),
  );
  return { stableId, puts };
}

async function openScene37(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
  await user.click(await screen.findByRole('button', { name: /37\. Quay at dusk/ }));
  const fork = await screen.findByRole('button', { name: 'Fork from this scene' });
  await waitFor(() => expect(fork).toBeEnabled());
  return fork;
}

describe('explicit Journal fork handoff', () => {
  it('settles to an explicit Open link without navigating, and double click sends one PUT', async () => {
    const user = userEvent.setup();
    const fx = useExplicitFixtures(async () => {
      await delay(20);
      return HttpResponse.json(childSnapshot(historicalForkStoryIdSync(storyId, 37)));
    });
    renderExplicit();
    const fork = await openScene37(user);
    fork.click();
    fork.click();
    const link = await screen.findByRole('link', { name: 'Open the new story' });
    expect(link).toHaveAttribute('href', `/play/${fx.stableId}`);
    expect(fx.puts.count).toBe(1);
    expect(push).not.toHaveBeenCalled();
  });

  it('a wrong returned story id is not accepted (negative)', async () => {
    const user = userEvent.setup();
    const fx = useExplicitFixtures(() =>
      HttpResponse.json(childSnapshot('11111111-1111-4111-8111-111111111111')),
    );
    renderExplicit();
    await user.click(await openScene37(user));
    await waitFor(() => expect(fx.puts.count).toBe(1));
    await new Promise((r) => setTimeout(r, 80));
    expect(screen.queryByRole('link', { name: 'Open the new story' })).not.toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it('a selection change while the ACK is pending yields no Open link or navigation (negative)', async () => {
    const user = userEvent.setup();
    const fx = useExplicitFixtures(async () => {
      await delay(60);
      return HttpResponse.json(childSnapshot(historicalForkStoryIdSync(storyId, 37)));
    });
    renderExplicit();
    await user.click(await openScene37(user));
    await waitFor(() => expect(fx.puts.count).toBe(1));
    await user.click(screen.getByRole('button', { name: 'switch selection' }));
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByRole('link', { name: 'Open the new story' })).not.toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it('a closed mode before click sends no PUT (negative)', async () => {
    const user = userEvent.setup();
    const fx = useExplicitFixtures(() => HttpResponse.json(childSnapshot(historicalForkStoryIdSync(storyId, 37))));
    renderExplicit();
    const fork = await openScene37(user);
    modeNow.current = false; // stale rendered admission now fails isCurrentMode
    await user.click(fork);
    await new Promise((r) => setTimeout(r, 60));
    expect(fx.puts.count).toBe(0);
    expect(push).not.toHaveBeenCalled();
  });
});
