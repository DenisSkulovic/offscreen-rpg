import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/api/query-keys';
import { makeDraft, fixtureDraftId } from '@/src/test/draft-fixtures';
import { fixtureIds } from '@/src/test/story-fixtures';
import { OwnerFenceContext } from '@/src/shared/api/web-owner';
import {
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
} from '@/src/test/web-owner-fixture';
import { PlayerStoryLibrary } from './player-story-library';

const viewerId = 'viewer-psl';
const olderId = '22222222-2222-4222-8222-222222222222';
const draftCursor = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
type Owner = ReturnType<typeof makeBoundOwner>;

const story = (id: string, title: string, name?: string) => ({
  id,
  title,
  storyteller: name ? { name } : null,
  status: 'active',
});

function seed(
  owner: Owner,
  s: { items: ReturnType<typeof story>[]; next?: string | null } | null,
  d: { items: ReturnType<typeof makeDraft>[]; next?: string | null } | null,
) {
  if (s) {
    owner.queryClient.setQueryData(queryKeys.storiesList(viewerId), {
      pages: [{ items: s.items, nextBefore: s.next ?? null }],
      pageParams: [null],
    });
  }
  if (d) {
    owner.queryClient.setQueryData(queryKeys.draftsList(viewerId), {
      pages: [{ items: d.items, nextCursor: d.next ?? null }],
      pageParams: [null],
    });
  }
}

function mount(owner: Owner) {
  return render(
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient}>
        <PlayerStoryLibrary viewerId={viewerId} />
      </QueryClientProvider>
    </OwnerFenceContext.Provider>,
  );
}

function stub(
  owner: Owner,
  respond: (url: URL) => { status?: number; body: unknown },
) {
  const f = makeFetchStub(async (call) => {
    const url = new URL(call.url, 'http://localhost');
    return markedResponse(owner.capture.ref.tag, respond(url));
  });
  vi.stubGlobal('fetch', f.stub);
  return f;
}

async function goHash(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

beforeEach(() => {
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('PlayerStoryLibrary Home', () => {
  it('offers one Continue for exactly one complete story', () => {
    const owner = makeBoundOwner();
    seed(
      owner,
      { items: [story(fixtureIds.storyId, 'Only tale')] },
      { items: [] },
    );
    mount(owner);
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
      'href',
      `/play/${fixtureIds.storyId}`,
    );
    expect(screen.queryByRole('link', { name: 'Choose' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Begin' })).toBeNull();
  });

  it('offers Choose for many stories and for a partial list', () => {
    const owner = makeBoundOwner();
    seed(
      owner,
      {
        items: [story(fixtureIds.storyId, 'One'), story(olderId, 'Two')],
      },
      { items: [] },
    );
    const first = mount(owner);
    expect(screen.getByRole('link', { name: 'Choose' })).toHaveAttribute(
      'href',
      '#my-stories',
    );
    first.unmount();

    const partial = makeBoundOwner();
    seed(
      partial,
      { items: [story(fixtureIds.storyId, 'One')], next: olderId },
      { items: [] },
    );
    mount(partial);
    expect(screen.getByRole('link', { name: 'Choose' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Continue' })).toBeNull();
  });

  it('resumes a sole draft, chooses among drafts, and begins only when both are empty', () => {
    const one = makeBoundOwner();
    seed(one, { items: [] }, { items: [makeDraft({ id: fixtureDraftId })] });
    const a = mount(one);
    expect(screen.getByRole('link', { name: 'Resume draft' })).toHaveAttribute(
      'href',
      `/stories/${fixtureDraftId}`,
    );
    a.unmount();

    const many = makeBoundOwner();
    seed(
      many,
      { items: [] },
      {
        items: [
          makeDraft({ id: fixtureDraftId }),
          makeDraft({ id: draftCursor }),
        ],
      },
    );
    const b = mount(many);
    expect(screen.getByRole('link', { name: 'Choose' })).toBeInTheDocument();
    b.unmount();

    const none = makeBoundOwner();
    seed(none, { items: [] }, { items: [] });
    mount(none);
    expect(screen.getByRole('link', { name: 'Begin' })).toHaveAttribute(
      'href',
      '/stories/new',
    );
  });

  it('never asserts empty while failed or pending (negative)', async () => {
    const owner = makeBoundOwner();
    owner.queryClient.setDefaultOptions({ queries: { retry: false } });
    stub(owner, (url) =>
      url.pathname.endsWith('/stories')
        ? { status: 500, body: { message: 'down' } }
        : { body: { items: [], nextCursor: null } },
    );
    mount(owner);
    expect(screen.queryByRole('link', { name: 'Begin' })).toBeNull();
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /could not be loaded/i,
      );
    });
    expect(screen.queryByRole('link', { name: 'Begin' })).toBeNull();
  });
});

describe('PlayerStoryLibrary collection', () => {
  it('follows hash modes, focuses the heading only on explicit switch', async () => {
    const user = userEvent.setup();
    const owner = makeBoundOwner();
    seed(
      owner,
      { items: [story(fixtureIds.storyId, 'Tale', 'Narrator')] },
      { items: [] },
    );
    mount(owner);
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'My stories' }));
    await goHash('#my-stories');
    const heading = await screen.findByRole('heading', { name: 'My stories' });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByText('Narrator')).toBeInTheDocument();

    // Back/forward style change: no forced focus.
    (document.activeElement as HTMLElement | null)?.blur();
    await goHash('');
    expect(
      await screen.findByRole('heading', { name: 'Home' }),
    ).not.toHaveFocus();
  });

  it('Choose is a native same-document anchor that opens My stories with heading focus', async () => {
    const user = userEvent.setup();
    const owner = makeBoundOwner();
    seed(
      owner,
      {
        items: [story(fixtureIds.storyId, 'One'), story(olderId, 'Two')],
      },
      { items: [] },
    );
    mount(owner);
    const choose = screen.getByRole('link', { name: 'Choose' });
    expect(choose).toHaveClass('action');
    expect(choose).toHaveAttribute('data-variant', 'primary');
    // Next Link would preventDefault and route client-side, never changing the
    // document hash; a native anchor performs the real fragment navigation.
    const prevented = vi.fn();
    choose.addEventListener('click', (e) => {
      if (e.defaultPrevented) prevented();
    });
    await user.click(choose);
    expect(prevented).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#my-stories');
    // jsdom does not dispatch hashchange for fragment navigation.
    await act(async () => {
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const heading = await screen.findByRole('heading', { name: 'My stories' });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it('shows one Open per row without prefetch and makes no detail request', () => {
    const owner = makeBoundOwner();
    window.location.hash = '#my-stories';
    const f = stub(owner, () => ({ body: {} }));
    seed(
      owner,
      { items: [story(fixtureIds.storyId, 'Tale'), story(olderId, 'Other')] },
      { items: [makeDraft({ id: fixtureDraftId, title: '' })] },
    );
    const { container } = mount(owner);
    const opens = screen.getAllByRole('link', { name: /^Open/ });
    expect(opens).toHaveLength(3);
    expect(opens.map((a) => a.getAttribute('href'))).toEqual([
      `/play/${fixtureIds.storyId}`,
      `/play/${olderId}`,
      `/stories/${fixtureDraftId}`,
    ]);
    expect(screen.getByText('Untitled draft')).toBeInTheDocument();
    expect(container.querySelector('[data-open][prefetch]')).toBeNull();
    expect(f.calls).toHaveLength(0);
  });

  it('loads the next page only on explicit request and focuses the first new row', async () => {
    const user = userEvent.setup();
    const owner = makeBoundOwner();
    window.location.hash = '#my-stories';
    const f = stub(owner, () => ({
      body: { items: [story(olderId, 'Older tale')], nextBefore: null },
    }));
    seed(
      owner,
      { items: [story(fixtureIds.storyId, 'Newest')], next: olderId },
      { items: [] },
    );
    mount(owner);
    expect(f.calls).toHaveLength(0);
    const button = screen.getByRole('button', { name: 'Older stories' });
    await user.click(button);
    await user.click(button);
    const open = await screen.findByRole('link', { name: 'Open Older tale' });
    await waitFor(() => expect(open).toHaveFocus());
    expect(f.calls).toHaveLength(1);
  });
});
