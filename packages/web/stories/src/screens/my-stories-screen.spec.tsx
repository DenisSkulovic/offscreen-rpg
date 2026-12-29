import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { HydrationBoundary, QueryClientProvider } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT_TAG,
  id,
  OWNER_TAG,
  RECORD_KEY,
  refusal,
  startRecord,
  story,
} from '../../test/fixtures/api';
import { readOnServer, renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { storyListOptions } from '../queries';
import { MyStoriesScreen } from './my-stories-screen';

const show = () =>
  renderScoped(
    <MyStoriesScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />,
  );
const loadMore = () => screen.getByRole('button', { name: 'Load more' });

describe('My stories', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('STW-9 lists stories still being started apart from playable ones', async () => {
    server.use(
      http.get('*/api/stories', () =>
        HttpResponse.json({
          items: [story(1, 'Tides'), story(2, 'Bells', 'being_started')],
        }),
      ),
    );
    show();
    const starting = await screen.findByRole('region', {
      name: 'Stories being started',
    });
    const playable = screen.getByRole('region', { name: 'Your stories' });
    expect(starting).toHaveTextContent('Bells');
    expect(starting).not.toHaveTextContent('Tides');
    expect(playable).toHaveTextContent('Tides');
    expect(playable).not.toHaveTextContent('Bells');
  });

  it('STW-110 offers to rename a story only to who may, and reads the list again after it', async () => {
    let name = 'Tides';
    server.use(
      http.get('*/api/stories', () =>
        HttpResponse.json({
          items: [{ ...story(1, name), mayRename: true }, story(2, 'Bells')],
        }),
      ),
      http.put('*/api/stories/:storyId/name', () => {
        name = 'Low water';
        return HttpResponse.json({ name });
      }),
    );
    show();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Rename Tides' }),
    );
    expect(
      screen.queryByRole('button', { name: 'Rename Bells' }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Save name' }),
    );
    expect(
      await screen.findByRole('link', { name: 'Open Low water' }),
    ).toBeInTheDocument();
  });

  it('STW-111 keeps the open window and its text when the story moves to the other list', async () => {
    let state: 'being_started' | 'playable' = 'being_started';
    server.use(
      http.get('*/api/stories', () =>
        HttpResponse.json({
          items: [{ ...story(1, 'Tides', state), mayRename: true }],
        }),
      ),
    );
    const { client } = show();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Rename Tides' }),
    );
    const field = await screen.findByRole('textbox', { name: 'Name' });
    await userEvent.type(field, ' at night');
    state = 'playable';
    await act(() => client.refetchQueries());
    await waitFor(() => {
      expect(
        screen.getByRole('region', { name: 'Your stories', hidden: true }),
      ).toHaveTextContent('Tides');
    });
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue(
      'Tides at night',
    );
  });

  it('STW-28 renders the stories the server read, without reading again', () => {
    const { client } = renderScoped(
      <HydrationBoundary state={readOnServer(OWNER_TAG, [story(1)])}>
        <MyStoriesScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />
      </HydrationBoundary>,
    );
    expect(screen.getByRole('link', { name: 'Open Story 1' })).toBeVisible();
    expect(client.isFetching()).toBe(0);
  });

  it('STW-7 STW-55 pages with the server cursor and keeps earlier rows', async () => {
    const cursors: (string | null)[] = [];
    server.use(
      http.get('*/api/stories', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        cursors.push(cursor);
        expect(request.headers.get('x-offscreen-owner')).toBe(OWNER_TAG);
        return HttpResponse.json(
          cursor ? { items: [story(2)] } : { items: [story(1)], next: 'a+b/=' },
        );
      }),
    );
    show();
    expect(
      await screen.findByRole('link', { name: 'Open Story 1' }),
    ).toHaveAttribute('href', `/stories/${id(1)}`);
    await userEvent.click(loadMore());
    expect(
      await screen.findByRole('link', { name: 'Open Story 2' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Open Story 1' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('group', { name: 'All stories' })).toHaveFocus();
    });
    expect(
      screen.queryByRole('button', { name: 'Load more' }),
    ).not.toBeInTheDocument();
    expect(cursors).toEqual([null, 'a+b/=']);
  });

  it('STW-7 keeps the loaded rows when the next page fails, then recovers', async () => {
    let fail = true;
    server.use(
      http.get('*/api/stories', ({ request }) => {
        if (!new URL(request.url).searchParams.has('cursor')) {
          return HttpResponse.json({ items: [story(1)], next: 'next' });
        }
        return fail
          ? new HttpResponse(null, { status: 503 })
          : HttpResponse.json({ items: [story(2)] });
      }),
    );
    show();
    await screen.findByRole('link', { name: 'Open Story 1' });
    await userEvent.click(loadMore());
    expect(await screen.findByRole('alert')).toHaveTextContent('not complete');
    expect(
      screen.getByRole('link', { name: 'Open Story 1' }),
    ).toBeInTheDocument();
    fail = false;
    await userEvent.click(loadMore());
    expect(
      await screen.findByRole('link', { name: 'Open Story 2' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('STW-8 claims empty only after a successful read', async () => {
    server.use(
      http.get('*/api/stories', () => HttpResponse.json({ items: [] })),
    );
    show();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByText('No stories yet')).not.toBeInTheDocument();
    expect(await screen.findByText('No stories yet')).toBeInTheDocument();
  });

  it.each([
    ['no story', []],
    ['a story', [story(1, 'Tides')]],
  ])(
    'STW-84 STW-8 tells of a start whose outcome is not known, beside %s read',
    (_name, items) => {
      window.sessionStorage.setItem(
        RECORD_KEY,
        JSON.stringify(startRecord(id(7))),
      );
      renderScoped(
        <HydrationBoundary state={readOnServer(OWNER_TAG, items)}>
          <MyStoriesScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />
        </HydrationBoundary>,
      );
      expect(screen.queryByText('No stories yet')).not.toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Check status' }),
      ).toHaveAttribute('href', `/stories/starts/${id(7)}`);
    },
  );

  it('STW-84 tells of it also while the list cannot be read', async () => {
    window.sessionStorage.setItem(
      RECORD_KEY,
      JSON.stringify(startRecord(id(7))),
    );
    server.use(
      http.get('*/api/stories', () => new HttpResponse(null, { status: 404 })),
    );
    show();
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Check status' })).toBeVisible();
  });

  it('STW-140 STW-141 moves a story that became ready or failed, and says so', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.use(
      http.get('*/api/stories', () =>
        HttpResponse.json({
          items: [story(1, 'Tides'), story(2, 'Bells', 'opening_failed')],
        }),
      ),
    );
    renderScoped(
      <HydrationBoundary
        state={readOnServer(OWNER_TAG, [
          story(1, 'Tides', 'being_set_up'),
          story(2, 'Bells', 'being_started'),
        ])}
      >
        <MyStoriesScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />
      </HydrationBoundary>,
    );
    expect(screen.queryByText(/Tides:/)).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(
      (
        await screen.findByText(
          'Tides: Ready to play. Bells: The first passage could not be written.',
        )
      ).closest('[aria-live="polite"]'),
    ).not.toBeNull();
    expect(
      screen.queryByRole('region', { name: 'Stories being started' }),
    ).not.toBeInTheDocument();
  });

  it('STW-8 shows a failed read as unavailable, not empty', async () => {
    server.use(
      http.get('*/api/stories', () => new HttpResponse(null, { status: 503 })),
    );
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'does not mean you have none',
    );
    expect(screen.queryByText('No stories yet')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('STW-30 Try again keeps the focus while the stories are read again', async () => {
    server.use(http.get('*/api/stories', () => refusal(404, 'not_found')));
    show();
    const again = await screen.findByRole('button', { name: 'Try again' });
    server.use(http.get('*/api/stories', () => delay('infinite')));
    await userEvent.click(again);
    await waitFor(() => {
      expect(again).toHaveAttribute('aria-disabled', 'true');
    });
    expect(again).toHaveFocus();
  });

  it.each([
    [
      'keeps the stories already read, with a notice',
      [story(1)],
      /could not be refreshed/,
      1,
    ],
    [
      'claims no longer that there are none',
      [],
      /does not mean you have none/,
      0,
    ],
  ])(
    'STW-1 STW-8 after a failed refresh %s',
    async (_name, items, words, rows) => {
      server.use(http.get('*/api/stories', () => HttpResponse.json({ items })));
      const { client } = show();
      await waitFor(() => {
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
      });
      server.use(http.get('*/api/stories', () => refusal(404, 'not_found')));
      await client.invalidateQueries({
        queryKey: storyListOptions(OWNER_TAG).queryKey,
      });
      expect(await screen.findByRole('alert')).toHaveTextContent(words);
      expect(screen.queryAllByRole('link', { name: /^Open/ })).toHaveLength(
        rows,
      );
      expect(screen.queryByText('No stories yet')).not.toBeInTheDocument();
    },
  );
});

it('STW-96 STW-120 the states before and after a story begins are told apart, and each leads to its page', async () => {
  const states = [
    ['being_set_up', 'The setup is being written.'],
    ['setup_failed', 'The setup could not be written.'],
    ['set_up', 'The setup is ready.'],
    ['being_started', 'The first passage is being written.'],
    ['playable', 'Ready to play.'],
  ] as const;
  server.use(
    http.get('*/api/stories', () =>
      HttpResponse.json({
        items: states.map(([state], n) => story(n + 1, state, state)),
      }),
    ),
  );
  show();
  for (const [n, [state, words]] of states.entries()) {
    const link = await screen.findByRole('link', { name: `Open ${state}` });
    expect(link).toHaveAccessibleDescription(words);
    expect(link).toHaveAttribute('href', `/stories/${id(n + 1)}`);
    expect(screen.getByText(words)).toBeVisible();
  }
});

it('STW-8 STW-84 does not show the empty state before the record of the tab was read', () => {
  const client = scopedQueryClient();
  client.setQueryData(storyListOptions(OWNER_TAG).queryKey, {
    pages: [{ items: [] }],
    pageParams: [undefined],
  });
  const page = document.createElement('div');
  page.innerHTML = renderToString(
    <QueryClientProvider client={client}>
      <MyStoriesScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />
    </QueryClientProvider>,
  );
  // Its room is kept, so that nothing moves when it shows.
  expect(
    within(page).getByText('No stories yet').closest('.invisible'),
  ).not.toBeNull();
});
