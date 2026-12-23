import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { id, OWNER_TAG, story } from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { MyStoriesScreen } from './my-stories-screen';

const show = () => renderScoped(<MyStoriesScreen ownerTag={OWNER_TAG} />);
const loadMore = () => screen.getByRole('button', { name: 'Load more' });

describe('My Stories', () => {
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

  it('STW-6 names the profile that writes a story, where it has one', async () => {
    server.use(
      http.get('*/api/stories', () =>
        HttpResponse.json({ items: [{ ...story(1), profileName: 'Noir' }] }),
      ),
    );
    show();
    expect(await screen.findByText('Noir')).toBeVisible();
  });

  it('STW-7 pages with the server cursor and keeps earlier rows', async () => {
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
      screen.getByRole('link', { name: 'Open Story 2' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Open Story 1' }),
    ).toBeInTheDocument();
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
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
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
});
