import { HydrationBoundary } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  id,
  OWNER_TAG,
  RECORD_KEY,
  refusal,
  startRecord,
  story,
  ACCOUNT_TAG,
} from '../../test/fixtures/api';
import { readOnServer, renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { storyListOptions } from '../queries';
import { HomeScreen } from './home-screen';

const answer = (body: object) => {
  server.use(http.get('*/api/stories', () => HttpResponse.json(body)));
};
const show = () =>
  renderScoped(<HomeScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />);
const link = (name: string) => screen.queryByRole('link', { name });

describe('Home', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('STW-1 shows loading, not an empty state, while reading', () => {
    answer({ items: [] });
    show();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(screen.queryByText('No stories yet')).not.toBeInTheDocument();
    expect(link('Begin')).not.toBeInTheDocument();
    expect(link('New story')).toHaveAttribute('href', '/stories/new');
  });

  it('STW-2 offers Begin for a verified empty read', async () => {
    let tag: string | null = null;
    server.use(
      http.get('*/api/stories', ({ request }) => {
        tag = request.headers.get('x-offscreen-owner');
        return HttpResponse.json({ items: [] });
      }),
    );
    show();
    expect(await screen.findByRole('link', { name: 'Begin' })).toHaveAttribute(
      'href',
      '/stories/new',
    );
    expect(tag).toBe(OWNER_TAG);
    expect(link('Continue')).not.toBeInTheDocument();
  });

  it('STW-3 offers the status check, not Begin, over an unresolved start', async () => {
    window.sessionStorage.setItem(
      RECORD_KEY,
      JSON.stringify(startRecord(id(7))),
    );
    answer({ items: [] });
    show();
    expect(
      await screen.findByRole('link', { name: 'Check status' }),
    ).toHaveAttribute('href', `/stories/starts/${id(7)}`);
    await waitFor(() => {
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
    expect(link('Begin')).not.toBeInTheDocument();
    expect(screen.queryByText('No stories yet')).not.toBeInTheDocument();
  });

  it.each([
    ['the only story', [story(1)], 'Continue'],
    ['several stories', [story(1), story(2)], 'My stories'],
  ])(
    'STW-54 still offers the way into %s over an unresolved start',
    (_name, items, name) => {
      window.sessionStorage.setItem(
        RECORD_KEY,
        JSON.stringify(startRecord(id(7))),
      );
      renderScoped(
        <HydrationBoundary state={readOnServer(OWNER_TAG, items)}>
          <HomeScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />
        </HydrationBoundary>,
      );
      expect(link('Check status')).toBeVisible();
      expect(link(name)).toBeVisible();
    },
  );

  it('STW-28 STW-2 renders the stories the server read, without reading again', () => {
    const { client } = renderScoped(
      <HydrationBoundary state={readOnServer(OWNER_TAG, [story(1)])}>
        <HomeScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />
      </HydrationBoundary>,
    );
    expect(link('Continue')).toHaveAttribute('href', `/stories/${id(1)}`);
    expect(client.isFetching()).toBe(0);
  });

  it.each([
    ['a server failure', () => refusal(503, 'unavailable'), 2],
    ['a transport failure', () => HttpResponse.error(), 2],
    ['a refusal', () => new HttpResponse(null, { status: 404 }), 1],
    ['a malformed body', () => HttpResponse.json({ view: 'begin' }), 1],
  ])(
    'STW-1 shows %s as unavailable, never as empty, and retries on request',
    async (...[, failure, attempts]) => {
      let calls = 0;
      server.use(
        http.get('*/api/stories', () => {
          calls += 1;
          return failure();
        }),
      );
      show();
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('does not mean you have none');
      expect(calls).toBe(attempts);
      expect(screen.queryByText('No stories yet')).not.toBeInTheDocument();
      expect(link('Begin')).not.toBeInTheDocument();

      answer({ items: [story(1), story(2)] });
      await userEvent.click(
        within(alert).getByRole('button', { name: 'Try again' }),
      );
      expect(
        await screen.findByRole('link', { name: 'My stories' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );

  it.each([
    ['keeps the way into the stories', [story(1)], true],
    ['offers no Begin', [], false],
  ])(
    'STW-1 after a failed refresh %s and says so',
    async (_name, items, isKept) => {
      answer({ items });
      const { client } = show();
      await screen.findByRole('link', { name: isKept ? 'Continue' : 'Begin' });
      server.use(http.get('*/api/stories', () => refusal(404, 'not_found')));
      await client.invalidateQueries({
        queryKey: storyListOptions(OWNER_TAG).queryKey,
      });
      expect(await screen.findByRole('alert')).toBeVisible();
      expect(link('Continue') !== null).toBe(isKept);
      expect(link('Begin')).not.toBeInTheDocument();
    },
  );

  it('STW-140 STW-141 shows that the only story became ready, and says so', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answer({ items: [story(1, 'Tides')] });
    renderScoped(
      <HydrationBoundary
        state={readOnServer(OWNER_TAG, [story(1, 'Tides', 'being_started')])}
      >
        <HomeScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />
      </HydrationBoundary>,
    );
    expect(link('See how it is going')).toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(await screen.findByRole('link', { name: 'Continue' })).toBeVisible();
    expect(
      screen.getByText('Tides: Ready to play.').closest('[aria-live="polite"]'),
    ).not.toBeNull();
  });
});
