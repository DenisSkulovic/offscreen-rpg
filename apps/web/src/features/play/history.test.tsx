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
import { StoryHistoryView } from './history';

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
