import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/api/query-keys';
import { fixtureIds } from '@/src/test/story-fixtures';
import { OwnerFenceContext } from '@/src/shared/api/web-owner';
import {
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
} from '@/src/test/web-owner-fixture';
import { LiveStoryList, useLiveStoryList } from './live-story-list';

const viewerId = 'viewer-list';
const olderId = '22222222-2222-4222-8222-222222222222';
type Owner = ReturnType<typeof makeBoundOwner>;
type ListReply = { status?: number; body: unknown };

afterEach(() => {
  vi.unstubAllGlobals();
});

function withOwner(owner: Owner, viewer: string) {
  return (
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient}>
        <LiveStoryList viewerId={viewer} />
      </QueryClientProvider>
    </OwnerFenceContext.Provider>
  );
}

/** Guarded GET /stories: asserts the v1 path and owner header before answering. */
function installList(
  owner: Owner,
  respond: (before: string | null) => ListReply | Promise<ListReply>,
) {
  const f = makeFetchStub(async (call) => {
    expect(call.ownerHeader).toBe(owner.capture.ref.tag);
    const url = new URL(call.url, 'http://localhost');
    expect(url.pathname).toBe('/api/web/v1/stories');
    return markedResponse(
      owner.capture.ref.tag,
      await respond(url.searchParams.get('before')),
    );
  });
  vi.stubGlobal('fetch', f.stub);
  return f;
}

function renderList(
  respond?: (before: string | null) => ListReply | Promise<ListReply>,
) {
  const owner = makeBoundOwner();
  if (respond) installList(owner, respond);
  const queryClient = owner.queryClient;
  queryClient.setQueryData(queryKeys.storiesList(viewerId), {
    pages: [
      {
        items: [
          {
            id: fixtureIds.storyId,
            title: 'Newest live',
            storyteller: null,
            status: 'active',
          },
        ],
        nextBefore: olderId,
      },
    ],
    pageParams: [null],
  });
  return render(withOwner(owner, viewerId));
}

describe('LiveStoryList useInfiniteQuery', () => {
  it('appends the next page once and shows end-of-list', async () => {
    const user = userEvent.setup();
    let pages = 0;
    renderList((before) => {
      pages += 1;
      expect(before).toBe(olderId);
      return {
        body: {
          items: [
            {
              id: olderId,
              title: 'Older live',
              storyteller: null,
              status: 'active',
            },
            {
              id: fixtureIds.storyId,
              title: 'Duplicate ignored',
              storyteller: null,
              status: 'active',
            },
          ],
          nextBefore: null,
        },
      };
    });
    expect(
      screen.getByRole('heading', { name: 'Newest live' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Your story')).toBeInTheDocument();
    expect(screen.queryByText(/Return here/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Enter story' })).toHaveAttribute(
      'href',
      `/play/${fixtureIds.storyId}`,
    );
    expect(screen.queryByText(/Continuing/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Older stories' }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Older live' }),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole('heading', { name: 'Newest live' }),
    ).toBeInTheDocument();
    expect(screen.getByText('One of your stories')).toBeInTheDocument();
    expect(screen.getByText('Other lives')).toBeInTheDocument();
    expect(screen.queryByText('Duplicate ignored')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'End of live stories.',
    );
    expect(pages).toBe(1);
  });

  it('does not claim empty stories when the list request failed', async () => {
    const owner = makeBoundOwner();
    owner.queryClient.setDefaultOptions({ queries: { retry: false } });
    installList(owner, () => ({ status: 500, body: { message: 'down' } }));
    render(withOwner(owner, viewerId));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /Stories could not be loaded/i,
      );
    });
    expect(
      screen.queryByText(/Every story begins with a situation/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/No live stories/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Enter story' }),
    ).not.toBeInTheDocument();
  });

  it('keeps one viewer cache out of another viewer list', () => {
    const harborOwner = makeBoundOwner();
    const harbor = harborOwner.queryClient;
    harbor.setQueryData(queryKeys.storiesList('viewer-harbor'), {
      pages: [
        {
          items: [
            {
              id: fixtureIds.storyId,
              title: 'Harbor only',
              storyteller: null,
              status: 'active',
            },
          ],
          nextBefore: null,
        },
      ],
      pageParams: [null],
    });
    const marshOwner = makeBoundOwner();
    const marsh = marshOwner.queryClient;
    marsh.setQueryData(queryKeys.storiesList('viewer-marsh'), {
      pages: [
        {
          items: [
            {
              id: olderId,
              title: 'Marsh only',
              storyteller: null,
              status: 'active',
            },
          ],
          nextBefore: null,
        },
      ],
      pageParams: [null],
    });
    const first = render(withOwner(harborOwner, 'viewer-harbor'));
    const second = render(withOwner(marshOwner, 'viewer-marsh'));
    expect(
      within(first.container).getByRole('heading', { name: 'Harbor only' }),
    ).toBeInTheDocument();
    expect(
      within(first.container).queryByText('Marsh only'),
    ).not.toBeInTheDocument();
    expect(
      within(second.container).getByRole('heading', { name: 'Marsh only' }),
    ).toBeInTheDocument();
    expect(
      within(second.container).queryByText('Harbor only'),
    ).not.toBeInTheDocument();
  });

  it('wraps a long Unicode title instead of keeping it on one line', () => {
    const css = readFileSync(
      path.join(__dirname, '../stories-library.css'),
      'utf8',
    );
    const titleRule = css.match(/\.stories-library__story-title\s*\{[^}]*\}/s);
    expect(titleRule?.[0]).toMatch(/overflow-wrap:\s*anywhere/);
    expect(titleRule?.[0]).toMatch(/min-width:\s*0/);
    expect(titleRule?.[0]).not.toMatch(/white-space:\s*nowrap/);
    expect(css).not.toMatch(/^(?:button|main|body|a|p)\s*\{/m);
    expect(css).not.toMatch(/\.story-demo|\.chamber\b/);
    const owner = makeBoundOwner();
    const queryClient = owner.queryClient;
    const title = `霧の港 — ${'とても長い名前'.repeat(12)}`;
    queryClient.setQueryData(queryKeys.storiesList(viewerId), {
      pages: [
        {
          items: [
            {
              id: fixtureIds.storyId,
              title,
              storyteller: null,
              status: 'active',
            },
          ],
          nextBefore: null,
        },
      ],
      pageParams: [null],
    });
    render(withOwner(owner, viewerId));
    expect(screen.getByRole('heading', { name: title })).toHaveClass(
      'stories-library__story-title',
    );
    expect(screen.getByRole('link', { name: 'Enter story' })).toHaveAttribute(
      'href',
      `/play/${fixtureIds.storyId}`,
    );
  });

  it('ignores a rapid second fetchNextPage while the first is in flight (negative)', async () => {
    const user = userEvent.setup();
    let pages = 0;
    renderList(async (before) => {
      pages += 1;
      await new Promise((r) => setTimeout(r, 80));
      expect(before).toBe(olderId);
      return {
        body: {
          items: [
            {
              id: olderId,
              title: 'Older live',
              storyteller: null,
              status: 'active',
            },
          ],
          nextBefore: null,
        },
      };
    });
    const button = screen.getByRole('button', { name: 'Older stories' });
    await user.click(button);
    await user.click(button);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Older live' }),
      ).toBeInTheDocument();
    });
    expect(pages).toBe(1);
  });
});

describe('useLiveStoryList', () => {
  it('dedupes rows and one fetch for rapid loadNext calls', async () => {
    const owner = makeBoundOwner();
    let pages = 0;
    installList(owner, async () => {
      pages += 1;
      await new Promise((r) => setTimeout(r, 40));
      return {
        body: {
          items: [
            {
              id: fixtureIds.storyId,
              title: 'Dup',
              storyteller: null,
              status: 'active',
            },
            {
              id: olderId,
              title: 'Older live',
              storyteller: null,
              status: 'active',
            },
          ],
          nextBefore: null,
        },
      };
    });
    owner.queryClient.setQueryData(queryKeys.storiesList(viewerId), {
      pages: [
        {
          items: [
            {
              id: fixtureIds.storyId,
              title: 'Newest live',
              storyteller: null,
              status: 'active',
            },
          ],
          nextBefore: olderId,
        },
      ],
      pageParams: [null],
    });
    const { result } = renderHook(() => useLiveStoryList(viewerId), {
      wrapper: ({ children }) => (
        <OwnerFenceContext.Provider value={owner.fence}>
          <QueryClientProvider client={owner.queryClient}>
            {children}
          </QueryClientProvider>
        </OwnerFenceContext.Provider>
      ),
    });
    await act(async () => {
      void result.current.loadNext();
      void result.current.loadNext();
    });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(pages).toBe(1);
    expect(result.current.items.map((i) => i.title)).toEqual([
      'Newest live',
      'Older live',
    ]);
  });
});
