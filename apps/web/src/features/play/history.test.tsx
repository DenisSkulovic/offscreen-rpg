import {
  vi,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { OwnerFenceContext, useWebOwner } from '@/src/shared/api/web-owner';
import {
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
} from '@/src/test/web-owner-fixture';
import { fixtureIds } from '@/src/test/story-fixtures';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  captureResourceGate,
  issueResourceRead,
  observeResourceRefusal,
  recordResourceRead,
  recoverResource,
} from '@/src/shared/api/resource-read-authority';
import { queryKeys } from '@/src/shared/api/query-keys';
import { makeStorySnapshot } from '@/src/test/story-fixtures';
import { act } from '@testing-library/react';
import {
  StoryHistoryContent,
  StoryHistoryView,
  useStoryHistoryCustody,
} from './history';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

const viewerId = 'viewer-history';
const storyA = fixtureIds.storyId;
const storyB = '99999999-9999-4999-8999-999999999999';
type Reply = { status?: number; body: unknown };
type Handler = { pattern: RegExp; reply: (url: URL) => Reply };
let handlers: Handler[] = [];

/** Local shim over the guarded transport: routes by v1 path, always checks the owner header. */
const server = {
  use(...added: Handler[]) {
    handlers = [...added, ...handlers];
  },
};
function get(path: string | RegExp, reply: (url: URL) => Reply): Handler {
  const pattern =
    typeof path === 'string'
      ? new RegExp(`^/api/web/v1${path.replace(/^\/api/, '')}$`)
      : new RegExp(path.source.replace('\\/api\\/', '\\/api\\/web\\/v1\\/'));
  return { pattern, reply };
}

const HttpResponse = {
  json: (body: unknown, init: { status?: number } = {}): Reply => ({
    body,
    ...(init.status === undefined ? {} : { status: init.status }),
  }),
};

function installFetch(tag: string) {
  const f = makeFetchStub((call) => {
    expect(call.ownerHeader).toBe(tag);
    expect(call.method).toBe('GET');
    const url = new URL(call.url, 'http://localhost');
    const handler = handlers.find((h) => h.pattern.test(url.pathname));
    if (!handler) throw new Error(`unhandled guarded request ${url.pathname}`);
    return markedResponse(tag, handler.reply(url));
  });
  vi.stubGlobal('fetch', f.stub);
}

beforeEach(() => {
  handlers = [];
  server.use(
    get(/\/api\/stories\/[^/]+\/scenes\/\d+$/, () => ({
      status: 404,
      body: { code: 'not_found' },
    })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  handlers = [];
});

/** Mirrors the keyed shell: private children mount only while the owner is active. */
function ActiveOnly({ children }: { children: ReactNode }) {
  const owner = useWebOwner();
  return owner.state === 'active' ? (
    <>{children}</>
  ) : (
    <p data-testid="owner-neutral">{owner.state}</p>
  );
}

function renderHistory(storyId: string) {
  const owner = makeBoundOwner();
  installFetch(owner.capture.ref.tag);
  const queryClient = owner.queryClient;
  return {
    queryClient,
    owner,
    ...render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <QueryClientProvider client={queryClient}>
          <ActiveOnly>
            <StoryHistoryView viewerId={viewerId} storyId={storyId} />
          </ActiveOnly>
        </QueryClientProvider>
      </OwnerFenceContext.Provider>,
    ),
  };
}

describe('StoryHistoryView useInfiniteQuery', () => {
  it('refuses “since you left” copy without a seen cursor (negative)', () => {
    renderHistory(storyA);
    expect(screen.queryByText(/since you left/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/does not advance fictional time/i),
    ).toBeInTheDocument();
  });

  it('loads and appends older passages with numeric before', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      get(`/api/stories/${storyA}/history`, (url) => {
        calls += 1;
        const before = url.searchParams.get('before');
        if (before === null) {
          return HttpResponse.json({
            items: [
              {
                id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                sequence: 4,
                content: {
                  version: 1,
                  title: 'Latest passage',
                  paragraphs: ['Newest.'],
                },
              },
            ],
            nextBefore: 3,
          });
        }
        expect(before).toBe('3');
        return HttpResponse.json({
          items: [
            {
              id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              sequence: 2,
              content: {
                version: 1,
                title: 'Older passage',
                paragraphs: ['Earlier.'],
              },
            },
          ],
          nextBefore: null,
        });
      }),
    );

    renderHistory(storyA);
    await user.click(
      screen.getByRole('button', { name: 'Read saved passages' }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /4\. Latest passage/ }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('heading', { name: '4. Latest passage' }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Load older' }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /2\. Older passage/ }),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole('button', { name: /4\. Latest passage/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'End of saved passages.',
    );
    expect(calls).toBe(2);
  });

  it('does not show story A chronology after switching to story B (negative)', async () => {
    const user = userEvent.setup();
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({
          items: [
            {
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              sequence: 1,
              content: {
                version: 1,
                title: 'Story A only',
                paragraphs: ['A'],
              },
            },
          ],
          nextBefore: null,
        }),
      ),
      get(`/api/stories/${storyB}/history`, () =>
        HttpResponse.json({
          items: [
            {
              id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              sequence: 1,
              content: {
                version: 1,
                title: 'Story B only',
                paragraphs: ['B'],
              },
            },
          ],
          nextBefore: null,
        }),
      ),
    );

    const first = renderHistory(storyA);
    await user.click(
      screen.getByRole('button', { name: 'Read saved passages' }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /1\. Story A only/ }),
      ).toBeInTheDocument();
    });
    first.unmount();

    renderHistory(storyB);
    expect(screen.queryByText('Story A only')).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Read saved passages' }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /1\. Story B only/ }),
      ).toBeInTheDocument();
    });
    expect(screen.queryByText('Story A only')).not.toBeInTheDocument();
  });

  it('reads one original passage and moves only through loaded records', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      get(`/api/stories/${storyA}/history`, (url) => {
        calls += 1;
        const before = url.searchParams.get('before');
        if (before === null) {
          return HttpResponse.json({
            items: [
              {
                id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                sequence: 4,
                content: {
                  version: 1,
                  title: 'Latest passage',
                  paragraphs: ['Newest sentence.', 'Hidden until opened.'],
                },
              },
              {
                id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                sequence: 9,
                content: {
                  version: 1,
                  title: 'Duplicate must not appear',
                  paragraphs: ['Duplicate body.'],
                },
              },
            ],
            nextBefore: 3,
          });
        }
        return HttpResponse.json({
          items: [
            {
              id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              sequence: 2,
              content: {
                version: 1,
                title: 'Older passage',
                paragraphs: ['Earlier sentence.'],
              },
            },
          ],
          nextBefore: null,
        });
      }),
    );

    renderHistory(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /4\. Latest passage/ })).toBeInTheDocument();
    });
    expect(screen.queryByText('Duplicate must not appear')).not.toBeInTheDocument();
    expect(screen.queryByText('Hidden until opened.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Passage 1500/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /4\. Latest passage/ }));
    expect(screen.getByRole('heading', { name: '4. Latest passage' })).toBeInTheDocument();
    expect(screen.getByText('Hidden until opened.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous saved passage' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next saved passage' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Load older' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Previous saved passage' })).toBeEnabled();
    });
    expect(calls).toBe(2);
    expect(screen.queryByRole('button', { name: 'Load older' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Previous saved passage' }));
    expect(screen.getByRole('heading', { name: '2. Older passage' })).toBeInTheDocument();
    expect(screen.queryByText('Hidden until opened.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next saved passage' })).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('End of saved passages.');

    await user.click(screen.getByRole('button', { name: 'Back to the overview' }));
    expect(screen.getByRole('button', { name: /2\. Older passage/ })).toBeInTheDocument();
    expect(screen.queryByText('Hidden until opened.')).not.toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('shows an empty history without inventing a passage', async () => {
    const user = userEvent.setup();
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({ items: [], nextBefore: null }),
      ),
    );
    renderHistory(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await waitFor(() => {
      expect(screen.getByText(/No passages in this range/)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Load older' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
  });

  it('does not keep a private passage after a 401 (negative)', async () => {
    const user = userEvent.setup();
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({
          items: [
            {
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              sequence: 1,
              content: {
                version: 1,
                title: 'Private passage',
                paragraphs: ['Secret sentence.'],
              },
            },
          ],
          nextBefore: null,
        }),
      ),
    );
    const first = renderHistory(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Private passage/ })).toBeInTheDocument();
    });
    first.unmount();

    server.use(
      get(`/api/stories/${storyB}/history`, () =>
        HttpResponse.json({ message: 'expired' }, { status: 401 }),
      ),
    );
    const second = renderHistory(storyB);
    expect(screen.queryByText('Secret sentence.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    // A marked 401 ends the owner; the keyed shell (mirrored by ActiveOnly)
    // replaces the private subtree instead of rendering a per-view alert.
    await waitFor(() => {
      expect(screen.getByTestId('owner-neutral')).toHaveTextContent('retired');
    });
    expect(second.owner.fence.getState()).toBe('retired');
    expect(screen.queryByText('Secret sentence.')).not.toBeInTheDocument();
    expect(screen.queryByText('Private passage')).not.toBeInTheDocument();
  });
});

/* ---- Journal admission, exact Check and selection custody (PX-E1-07 T03) ---- */

const passageP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const passageQ = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const HASH = 'c'.repeat(64);

function historyItem(id: string, sequence: number, title: string) {
  return {
    id,
    sequence,
    content: { version: 1, title, paragraphs: [`${title} prose.`] },
  };
}

function sceneBody(sequence: number, passageId: string, extra = {}) {
  return {
    id: storyA,
    revision: 9,
    viewVersion: 2,
    canRespond: false,
    items: [{ key: 'lantern', label: 'Salt lantern', holderKey: 'player' }],
    decision: null,
    waiting: null,
    lineage: null,
    current: {
      id: passageId,
      content: { version: 1, title: 'Scene', paragraphs: ['Scene.'] },
      interaction: null,
    },
    resolution: null,
    asOfSequence: sequence,
    checkpointHash: HASH,
    canon: { rootHash: null, rootRevision: 0 },
    ...extra,
  };
}

const modeRef = { current: true };
let hold: Promise<void> | null = null;

function AdmittedJournal({
  storyId,
  rootOn,
  mode,
}: {
  storyId: string;
  rootOn: boolean;
  mode: boolean;
}) {
  const queryClient = useQueryClient();
  const owner = useWebOwner();
  const custody = useStoryHistoryCustody(viewerId, storyId);
  modeRef.current = mode;
  const root = rootOn
    ? captureResourceGate(
        queryClient,
        { viewerId, storyId, kind: 'snapshot' },
        owner.renderCapture,
      )
    : null;
  return (
    <>
      <p data-testid="retained">{custody.selected?.id ?? 'none'}</p>
      {root === null ? <p data-testid="neutral">Check</p> : null}
      {root === null ? null : (
        <StoryHistoryContent
          viewerId={viewerId}
          storyId={storyId}
          custody={custody}
          admission={{ root, isCurrentMode: () => modeRef.current }}
        />
      )}
    </>
  );
}

function renderAdmitted(storyId: string) {
  const owner = makeBoundOwner();
  const requests: string[] = [];
  const stub = makeFetchStub((call) => {
    requests.push(new URL(call.url, 'http://localhost').pathname);
    const url = new URL(call.url, 'http://localhost');
    const handler = handlers.find((h) => h.pattern.test(url.pathname));
    if (!handler) throw new Error(`unhandled guarded request ${url.pathname}`);
    const response = markedResponse(owner.capture.ref.tag, handler.reply(url));
    if (hold && /\/scenes\/\d+$/.test(url.pathname)) {
      const gate = hold;
      return gate.then(() => response);
    }
    return response;
  });
  vi.stubGlobal('fetch', stub.stub);
  const tree = (props: {
    rootOn: boolean;
    mode: boolean;
    storyId?: string;
  }) => (
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient as QueryClient}>
        <ActiveOnly>
          <AdmittedJournal storyId={storyId} {...props} />
        </ActiveOnly>
      </QueryClientProvider>
    </OwnerFenceContext.Provider>
  );
  const view = render(tree({ rootOn: true, mode: true }));
  return {
    owner,
    requests,
    set: (props: { rootOn: boolean; mode: boolean; storyId?: string }) =>
      view.rerender(tree(props)),
  };
}

describe('Journal admission and exact Check', () => {
  it('issues no history read while the mode is inactive or the root refuses', () => {
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({ items: [], nextBefore: null }),
      ),
    );
    const view = renderAdmitted(storyA);
    view.set({ rootOn: true, mode: false });
    expect(screen.queryByLabelText('Saved chronology')).not.toBeInTheDocument();
    view.set({ rootOn: false, mode: true });
    expect(screen.getByTestId('neutral')).toBeInTheDocument();
    expect(view.requests).toEqual([]);
  });

  it('history 404 hides the reader and Check restores only after a committed read', async () => {
    const user = userEvent.setup();
    let ok = false;
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        ok
          ? HttpResponse.json({
              items: [historyItem(passageP, 5, 'First saved')],
              nextBefore: null,
            })
          : HttpResponse.json({ code: 'not_found' }, { status: 404 }),
      ),
    );
    renderAdmitted(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    const check = await screen.findByRole('button', { name: 'Check saved chronology' });
    expect(screen.queryByRole('button', { name: /First saved/ })).not.toBeInTheDocument();
    await user.click(check);
    expect(screen.getByRole('button', { name: 'Check saved chronology' })).toBeInTheDocument();
    ok = true;
    await user.click(screen.getByRole('button', { name: 'Check saved chronology' }));
    expect(await screen.findByRole('button', { name: /5\. First saved/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check saved chronology' })).not.toBeInTheDocument();
  });

  it('checkpoint 404 keeps prose, hides checkpoint data, and Check needs the exact passage', async () => {
    const user = userEvent.setup();
    let scene: 'refuse' | 'wrong' | 'good' = 'refuse';
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({
          items: [historyItem(passageP, 5, 'First saved')],
          nextBefore: null,
        }),
      ),
      get(/\/api\/stories\/[^/]+\/scenes\/5$/, () =>
        scene === 'refuse'
          ? HttpResponse.json({ code: 'not_found' }, { status: 404 })
          : HttpResponse.json(sceneBody(5, scene === 'wrong' ? passageQ : passageP)),
      ),
    );
    renderAdmitted(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    const check = await screen.findByRole('button', { name: 'Check saved scene' });
    expect(screen.getByText('First saved prose.')).toBeInTheDocument();
    expect(screen.queryByText(/Salt lantern/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fork from this scene' })).not.toBeInTheDocument();

    scene = 'wrong';
    await user.click(check);
    expect(screen.getByRole('button', { name: 'Check saved scene' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fork from this scene' })).not.toBeInTheDocument();

    scene = 'good';
    await user.click(screen.getByRole('button', { name: 'Check saved scene' }));
    expect(await screen.findByRole('button', { name: 'Fork from this scene' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check saved scene' })).not.toBeInTheDocument();
  });

  it('closing the mode while Check is in flight cannot restore the checkpoint', async () => {
    const user = userEvent.setup();
    let scene: 'refuse' | 'good' = 'refuse';
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({
          items: [historyItem(passageP, 5, 'First saved')],
          nextBefore: null,
        }),
      ),
      get(/\/api\/stories\/[^/]+\/scenes\/5$/, () =>
        scene === 'refuse'
          ? HttpResponse.json({ code: 'not_found' }, { status: 404 })
          : HttpResponse.json(sceneBody(5, passageP)),
      ),
    );
    const view = renderAdmitted(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    await screen.findByRole('button', { name: 'Check saved scene' });
    scene = 'good';
    let release!: () => void;
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await user.click(screen.getByRole('button', { name: 'Check saved scene' }));
    // Mode closes and reopens while the exact Check read is still in flight.
    view.set({ rootOn: true, mode: false });
    view.set({ rootOn: true, mode: true });
    release();
    hold = null;
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId('retained')).toHaveTextContent(passageP);
    expect(screen.getByRole('button', { name: 'Check saved scene' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fork from this scene' })).not.toBeInTheDocument();
    // A fresh Check on the exact current passage restores.
    await user.click(screen.getByRole('button', { name: 'Check saved scene' }));
    expect(await screen.findByRole('button', { name: 'Fork from this scene' })).toBeInTheDocument();
  });

  it('root refusal unmounts the content but retains the selected identity; A to B resets', async () => {
    const user = userEvent.setup();
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({
          items: [historyItem(passageP, 5, 'First saved')],
          nextBefore: null,
        }),
      ),
      get(/\/api\/stories\/[^/]+\/scenes\/5$/, () =>
        HttpResponse.json(sceneBody(5, passageP)),
      ),
    );
    const view = renderAdmitted(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    expect(screen.getByTestId('retained')).toHaveTextContent(passageP);
    view.set({ rootOn: false, mode: true });
    expect(screen.queryByText('First saved prose.')).not.toBeInTheDocument();
    expect(screen.getByTestId('retained')).toHaveTextContent(passageP);
    const before = view.requests.length;
    view.set({ rootOn: true, mode: true });
    expect(await screen.findByText('First saved prose.')).toBeInTheDocument();
    expect(view.requests.length).toBeGreaterThanOrEqual(before);
  });

  it('a partial page never drops the selection; a complete result without it does', async () => {
    const user = userEvent.setup();
    let complete = false;
    server.use(
      get(`/api/stories/${storyA}/history`, (url) => {
        if (url.searchParams.get('before') === '3') {
          return HttpResponse.json({ items: [historyItem(passageQ, 2, 'Older')], nextBefore: null });
        }
        return complete
          ? HttpResponse.json({ items: [historyItem(passageQ, 2, 'Older')], nextBefore: null })
          : HttpResponse.json({
              items: [historyItem(passageP, 5, 'First saved')],
              nextBefore: 3,
            });
      }),
      get(/\/api\/stories\/[^/]+\/scenes\/\d+$/, () =>
        HttpResponse.json({ code: 'not_found' }, { status: 404 }),
      ),
    );
    renderAdmitted(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    expect(screen.getByTestId('retained')).toHaveTextContent(passageP);
    complete = true;
    await user.click(screen.getByRole('button', { name: 'Back to the overview' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    await user.click(screen.getByRole('button', { name: 'Back to the overview' }));
    await user.click(screen.getByRole('button', { name: 'Show latest passages' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /5\. First saved/ })).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('retained')).toHaveTextContent('none');
  });

  /** The React-held click handler of a rendered element, kept past unmount. */
  function heldClick(element: HTMLElement): () => void {
    const key = Object.keys(element).find((k) => k.startsWith('__reactProps'))!;
    return (element as unknown as Record<string, { onClick: () => void }>)[key]!
      .onClick;
  }

  const snapshotRef = { viewerId, storyId: storyA, kind: 'snapshot' } as const;

  async function recoverRoot(view: ReturnType<typeof renderAdmitted>) {
    const qc = view.owner.queryClient as QueryClient;
    const refusal = issueResourceRead(qc, snapshotRef, view.owner.capture);
    expect(observeResourceRefusal(qc, refusal)).toBe(true);
    const ok = await recoverResource(
      qc,
      snapshotRef,
      view.owner.capture,
      async () => {
        const ticket = issueResourceRead(qc, snapshotRef, view.owner.capture);
        qc.setQueryData(
          queryKeys.storySnapshot(viewerId, storyA),
          makeStorySnapshot(),
        );
        recordResourceRead(qc, ticket);
        return {
          status: 'success',
          data: qc.getQueryData(queryKeys.storySnapshot(viewerId, storyA)),
        };
      },
    );
    expect(ok).toBe(true);
  }

  it('root recovery does not reopen a refused history', async () => {
    const user = userEvent.setup();
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({ code: 'not_found' }, { status: 404 }),
      ),
    );
    const view = renderAdmitted(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await screen.findByRole('button', { name: 'Check saved chronology' });
    const issued = view.requests.length;
    view.set({ rootOn: false, mode: true });
    await recoverRoot(view);
    view.set({ rootOn: true, mode: true });
    expect(
      await screen.findByRole('button', { name: 'Check saved chronology' }),
    ).toBeInTheDocument();
    expect(view.requests.length).toBe(issued);
  });

  it('history recovery does not reopen a refused checkpoint', async () => {
    const user = userEvent.setup();
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({
          items: [historyItem(passageP, 5, 'First saved')],
          nextBefore: null,
        }),
      ),
      get(/\/api\/stories\/[^/]+\/scenes\/5$/, () =>
        HttpResponse.json({ code: 'not_found' }, { status: 404 }),
      ),
    );
    const view = renderAdmitted(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    await screen.findByRole('button', { name: 'Check saved scene' });
    const qc = view.owner.queryClient as QueryClient;
    const refusal = issueResourceRead(
      qc,
      { viewerId, storyId: storyA, kind: 'history' },
      view.owner.capture,
    );
    act(() => {
      expect(observeResourceRefusal(qc, refusal)).toBe(true);
    });
    await user.click(
      await screen.findByRole('button', { name: 'Check saved chronology' }),
    );
    expect(
      await screen.findByRole('button', { name: 'Check saved scene' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fork from this scene' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Salt lantern/)).not.toBeInTheDocument();
  });

  it('an invalid checkpoint hash leaves the scene unavailable (negative)', async () => {
    const user = userEvent.setup();
    let hash = 'not-a-hash';
    let refuse = true;
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({
          items: [historyItem(passageP, 5, 'First saved')],
          nextBefore: null,
        }),
      ),
      get(/\/api\/stories\/[^/]+\/scenes\/5$/, () =>
        refuse
          ? HttpResponse.json({ code: 'not_found' }, { status: 404 })
          : HttpResponse.json(sceneBody(5, passageP, { checkpointHash: hash })),
      ),
    );
    renderAdmitted(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    await screen.findByRole('button', { name: 'Check saved scene' });
    refuse = false;
    await user.click(screen.getByRole('button', { name: 'Check saved scene' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole('button', { name: 'Check saved scene' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fork from this scene' })).not.toBeInTheDocument();
    hash = HASH;
    await user.click(screen.getByRole('button', { name: 'Check saved scene' }));
    expect(await screen.findByRole('button', { name: 'Fork from this scene' })).toBeInTheDocument();
  });

  it('a stale-mode handler cannot initiate a read', async () => {
    const user = userEvent.setup();
    let ok = false;
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        ok
          ? HttpResponse.json({
              items: [historyItem(passageP, 5, 'First saved')],
              nextBefore: 3,
            })
          : HttpResponse.json({ code: 'not_found' }, { status: 404 }),
      ),
    );
    const view = renderAdmitted(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    const check = heldClick(
      await screen.findByRole('button', { name: 'Check saved chronology' }),
    );
    ok = true;
    const before = view.requests.length;
    view.set({ rootOn: true, mode: false });
    await act(async () => {
      check();
    });
    expect(view.requests.length).toBe(before);
    view.set({ rootOn: true, mode: true });
    await user.click(screen.getByRole('button', { name: 'Check saved chronology' }));
    expect(await screen.findByRole('button', { name: /5\. First saved/ })).toBeInTheDocument();
  });

  it('owner or story change invalidates old callbacks', async () => {
    const user = userEvent.setup();
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({
          items: [historyItem(passageP, 5, 'First saved')],
          nextBefore: null,
        }),
      ),
      get(/\/api\/stories\/[^/]+\/scenes\/5$/, () =>
        HttpResponse.json({ code: 'not_found' }, { status: 404 }),
      ),
    );
    const view = renderAdmitted(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    const check = heldClick(
      await screen.findByRole('button', { name: 'Check saved scene' }),
    );
    const before = view.requests.length;
    view.set({ rootOn: true, mode: true, storyId: storyB });
    await act(async () => {
      check();
    });
    view.owner.fence.retire();
    await act(async () => {
      check();
    });
    expect(view.requests.slice(before).filter((r) => /scenes\/5$/.test(r))).toEqual([]);
  });

  it('A to B to A during a held Check leaves the old flight unable to restore', async () => {
    const user = userEvent.setup();
    let scene: 'refuse' | 'good' = 'refuse';
    server.use(
      get(`/api/stories/${storyA}/history`, () =>
        HttpResponse.json({
          items: [
            historyItem(passageP, 5, 'First saved'),
            historyItem(passageQ, 4, 'Second saved'),
          ],
          nextBefore: null,
        }),
      ),
      get(/\/api\/stories\/[^/]+\/scenes\/5$/, () =>
        scene === 'refuse'
          ? HttpResponse.json({ code: 'not_found' }, { status: 404 })
          : HttpResponse.json(sceneBody(5, passageP)),
      ),
    );
    renderAdmitted(storyA);
    await user.click(screen.getByRole('button', { name: 'Read saved passages' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    await screen.findByRole('button', { name: 'Check saved scene' });
    scene = 'good';
    let release!: () => void;
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await user.click(screen.getByRole('button', { name: 'Check saved scene' }));
    await user.click(screen.getByRole('button', { name: 'Back to the overview' }));
    await user.click(await screen.findByRole('button', { name: /4\. Second saved/ }));
    await user.click(screen.getByRole('button', { name: 'Back to the overview' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    release();
    hold = null;
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('button', { name: 'Fork from this scene' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Salt lantern/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check saved scene' })).toBeInTheDocument();
  });
});
