import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { HomeScreen } from '../src';
import { id, OWNER_TAG, startMockServer, startRecord, story } from './msw';
import { renderScoped } from './render';

const server = startMockServer();
afterEach(() => {
  window.sessionStorage.clear();
});

const answer = (body: object) => {
  server.use(http.get('*/api/stories', () => HttpResponse.json(body)));
};
const show = () => renderScoped(<HomeScreen ownerTag={OWNER_TAG} />);
const link = (name: string) => screen.queryByRole('link', { name });

describe('Home', () => {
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
      `offscreen.start.${OWNER_TAG}`,
      JSON.stringify(startRecord(id(7))),
    );
    answer({ items: [] });
    show();
    expect(
      await screen.findByRole('link', { name: 'Check status' }),
    ).toHaveAttribute('href', `/stories/starts/${id(7)}`);
    await waitFor(() =>
      expect(screen.queryByRole('status')).not.toBeInTheDocument(),
    );
    expect(link('Begin')).not.toBeInTheDocument();
    expect(screen.queryByText('No stories yet')).not.toBeInTheDocument();
  });

  it('STW-2 offers Continue into the sole story', async () => {
    answer({ items: [story(1)] });
    show();
    expect(
      await screen.findByRole('link', { name: 'Continue' }),
    ).toHaveAttribute('href', `/stories/${id(1)}`);
    expect(link('My Stories')).not.toBeInTheDocument();
  });

  it('STW-2 offers My stories for several stories', async () => {
    answer({ items: [story(1), story(2)] });
    show();
    expect(
      await screen.findByRole('link', { name: 'My Stories' }),
    ).toHaveAttribute('href', '/stories');
    expect(link('Continue')).not.toBeInTheDocument();
  });

  it('STW-28 renders the server-loaded page without reading again', () => {
    renderScoped(
      <HomeScreen ownerTag={OWNER_TAG} initialHome={{ items: [story(1)] }} />,
    );
    expect(link('Continue')).toBeInTheDocument();
  });

  it.each([
    ['a server failure', () => refusalBody(503, 'unavailable'), 2],
    ['a transport failure', () => HttpResponse.error(), 2],
    ['a refusal', () => new HttpResponse(null, { status: 404 }), 1],
    ['a malformed body', () => HttpResponse.json({ view: 'begin' }), 1],
  ])(
    'STW-5 shows %s as unavailable, never as empty, and retries on request',
    async (...[, failure, attempts]) => {
      let calls = 0;
      server.use(
        http.get('*/api/stories', () => {
          calls += 1;
          return failure();
        }),
      );
      show();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'does not mean you have none',
      );
      expect(calls).toBe(attempts);
      expect(screen.queryByText('No stories yet')).not.toBeInTheDocument();
      expect(link('Begin')).not.toBeInTheDocument();

      answer({ items: [story(1), story(2)] });
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(
        await screen.findByRole('link', { name: 'My Stories' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );
});

function refusalBody(status: number, code: string) {
  return HttpResponse.json({ type: 'about:blank', status, code }, { status });
}
