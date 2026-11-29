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
import { delay } from 'msw';
import { queryKeys } from '@/src/shared/api/query-keys';
import { makeCampaign } from '@/src/test/campaign-fixtures';
import { makeStorySnapshot, fixtureIds } from '@/src/test/story-fixtures';
import { CampaignSettingsEditor } from './campaign-settings';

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
const viewerId = 'viewer-settings';

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  server.resetHandlers();
});

afterAll(() => {
  server.close();
});

function renderSettings(campaign = makeCampaign(), onSnapshot = vi.fn()) {
  const story = makeStorySnapshot({
    title: 'Settings scene',
  });
  const queryClient = newOwner().queryClient;
  server.use(
    http.get('/api/stories/presets/catalogue', () => HttpResponse.json([])),
    http.get('/api/stories/presets', () => HttpResponse.json([])),
  );
  return {
    onSnapshot,
    campaign,
    queryClient,
    story,
    ...render(
      <OwnerShell><QueryClientProvider client={queryClient}>
        <CampaignSettingsEditor
          viewerId={viewerId}
          story={{ ...story, campaign }}
          campaign={campaign}
          onSnapshot={onSnapshot}
        />
      </QueryClientProvider></OwnerShell>,
    ),
  };
}

describe('CampaignSettingsEditor RHF session', () => {
  it('keeps dirty tone edits when a newer revision arrives (negative)', async () => {
    const user = userEvent.setup();
    const first = makeCampaign();
    const { rerender, onSnapshot, queryClient, story } = renderSettings(first);
    const details = screen
      .getByText(/Storyteller settings/i)
      .closest('details');
    expect(details).toBeTruthy();
    if (details && !details.open) {
      details.open = true;
    }

    const tone = screen.getByLabelText(/^Tone/i);
    await user.clear(tone);
    await user.type(tone, 'Keep this dirty tone.');

    const newer = {
      ...first,
      settings: {
        ...first.settings,
        revision: 2,
        creative: {
          ...first.settings.creative,
          tone: 'Server won the race.',
        },
      },
    };

    rerender(
      <OwnerShell><QueryClientProvider client={queryClient}>
        <CampaignSettingsEditor
          viewerId={viewerId}
          story={{ ...story, campaign: newer }}
          campaign={newer}
          onSnapshot={onSnapshot}
        />
      </QueryClientProvider></OwnerShell>,
    );

    expect(
      screen.getByDisplayValue('Keep this dirty tone.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /newer revision \(2\) arrived while these fields were dirty/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByDisplayValue('Server won the race.'),
    ).not.toBeInTheDocument();
  });

  it('retries the frozen preset UUID/body, not newly typed values (negative)', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    const ids: string[] = [];
    server.use(
      http.get('/api/stories/presets/catalogue', () => HttpResponse.json([])),
      http.get('/api/stories/presets', () => HttpResponse.json([])),
      http.put('/api/stories/presets/:id', async ({ request, params }) => {
        ids.push(String(params.id));
        bodies.push(await request.json());
        return HttpResponse.json({ error: 'Unavailable' }, { status: 500 });
      }),
    );

    renderSettings();
    const details = screen
      .getByText(/Storyteller settings/i)
      .closest('details');
    if (details && !details.open) {
      details.open = true;
    }

    await user.clear(screen.getByLabelText(/Private preset name/i));
    await user.type(
      screen.getByLabelText(/Private preset name/i),
      'First name',
    );
    await user.click(
      screen.getByRole('button', { name: 'Save as a private preset' }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Retry preset save' }),
      ).toBeInTheDocument();
    });

    await user.clear(screen.getByLabelText(/Private preset name/i));
    await user.type(
      screen.getByLabelText(/Private preset name/i),
      'Changed after freeze',
    );
    await user.click(screen.getByRole('button', { name: 'Retry preset save' }));
    await waitFor(() => {
      expect(ids.length).toBe(2);
    });
    expect(ids[0]).toBe(ids[1]);
    expect(bodies[0]).toEqual(bodies[1]);
    expect((bodies[0] as { name: string }).name).toBe('First name');
  });

  it('scopes settings history to the current story id', async () => {
    const user = userEvent.setup();
    const storyA = fixtureIds.storyId;
    const storyB = '99999999-9999-4999-8999-999999999999';
    server.use(
      http.get('/api/stories/presets/catalogue', () => HttpResponse.json([])),
      http.get('/api/stories/presets', () => HttpResponse.json([])),
      http.get(`/api/stories/${storyA}/settings`, () =>
        HttpResponse.json([
          {
            settings: makeCampaign().settings,
            createdAt: '2026-11-12T10:00:00.000Z',
          },
        ]),
      ),
      http.get(`/api/stories/${storyB}/settings`, () =>
        HttpResponse.json([
          {
            settings: {
              ...makeCampaign().settings,
              revision: 9,
              creative: {
                ...makeCampaign().settings.creative,
                tone: 'Story B history only',
              },
            },
            createdAt: '2026-11-12T11:00:00.000Z',
          },
        ]),
      ),
    );

    const campaign = makeCampaign();
    const onSnapshot = vi.fn();
    const queryClient = newOwner().queryClient;
    const baseStory = makeStorySnapshot({ id: storyA, title: 'A' });
    const { rerender } = render(
      <OwnerShell><QueryClientProvider client={queryClient}>
        <CampaignSettingsEditor
          viewerId={viewerId}
          story={
            { ...baseStory, campaign } as typeof baseStory & {
              campaign: typeof campaign;
            }
          }
          campaign={campaign}
          onSnapshot={onSnapshot}
        />
      </QueryClientProvider></OwnerShell>,
    );
    const details = screen
      .getByText(/Storyteller settings/i)
      .closest('details');
    if (details && !details.open) {
      details.open = true;
    }
    await user.click(
      screen.getByRole('button', { name: 'Show saved settings history' }),
    );
    await waitFor(() => {
      expect(screen.getByText(/Revision 1/)).toBeInTheDocument();
    });

    const storyBSnapshot = makeStorySnapshot({ id: storyB, title: 'B' });
    rerender(
      <OwnerShell><QueryClientProvider client={queryClient}>
        <CampaignSettingsEditor
          key={storyB}
          viewerId={viewerId}
          story={
            { ...storyBSnapshot, campaign } as typeof storyBSnapshot & {
              campaign: typeof campaign;
            }
          }
          campaign={campaign}
          onSnapshot={onSnapshot}
        />
      </QueryClientProvider></OwnerShell>,
    );
    expect(screen.queryByText(/Story B history only/)).not.toBeInTheDocument();
  });
});

describe('CampaignSettingsEditor owner races (NEXT-E1-11)', () => {
  async function saveFirstPreset(user: ReturnType<typeof userEvent.setup>) {
    const details = screen.getByText(/Storyteller settings/i).closest('details');
    if (details && !details.open) details.open = true;
    await user.clear(screen.getByLabelText(/Private preset name/i));
    await user.type(screen.getByLabelText(/Private preset name/i), 'First name');
    await user.click(screen.getByRole('button', { name: 'Save as a private preset' }));
  }
  const presetBody = () => ({
    id: 'preset-1',
    name: 'First name',
    creative: makeCampaign().settings.creative,
  });
  const presetsState = (queryClient: { getQueryCache: () => { find: (f: { queryKey: unknown }) => { state: { isInvalidated: boolean } } | undefined } }) =>
    queryClient.getQueryCache().find({ queryKey: queryKeys.presets(viewerId) })?.state.isInvalidated ?? false;

  it('current owner reports success and invalidates the presets list (control)', async () => {
    const user = userEvent.setup();
    const { queryClient } = renderSettings();
    server.use(
      http.put('/api/stories/presets/:id', async () => HttpResponse.json(presetBody())),
    );
    await saveFirstPreset(user);
    await waitFor(() => {
      expect(screen.getByText('Private preset saved.')).toBeInTheDocument();
    });
    const sentPut = sent.find((r) => r.method === 'PUT');
    expect(sentPut?.owner).toBe(ownerNow.capture.ref.tag);
    expect(presetsState(queryClient)).toBe(false);
  });

  it('stale preset success reports nothing and does not invalidate (negative)', async () => {
    const user = userEvent.setup();
    const { queryClient } = renderSettings();
    let presetListGets = 0;
    server.use(
      http.get('/api/stories/presets', () => {
        presetListGets += 1;
        return HttpResponse.json([]);
      }),
      http.put('/api/stories/presets/:id', async () => {
        await delay(60);
        return HttpResponse.json(presetBody());
      }),
    );
    await saveFirstPreset(user);
    await waitFor(() => {
      expect(sent.some((r) => r.method === 'PUT')).toBe(true);
    });
    const getsBefore = presetListGets;
    ownerNow.fence.suspend();
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByText('Private preset saved.')).not.toBeInTheDocument();
    expect(presetsState(queryClient)).toBe(false);
    expect(presetListGets).toBe(getsBefore);
    expect(sent.filter((r) => r.method === 'PUT')).toHaveLength(1);
  });
});
