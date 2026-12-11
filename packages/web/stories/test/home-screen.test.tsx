import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { HomeScreen } from '../src';
import { id, OWNER_TAG, story, startMockServer, launchRecord } from './msw';
import { renderScoped } from './render';

const server = startMockServer();

const answer = (body: object) =>
  server.use(http.get('*/api/stories/home', () => HttpResponse.json(body)));
const none = { launches: [], moreLaunches: false };
const show = () =>
  renderScoped(<HomeScreen userId="user-1" ownerTag={OWNER_TAG} />);
const link = (name: string) => screen.queryByRole('link', { name });

describe('Home', () => {
  it('STW-1 shows loading, not an empty state, while reading', () => {
    answer({ view: 'begin', ...none });
    show();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(screen.queryByText('No stories yet')).not.toBeInTheDocument();
    expect(link('New story')).toHaveAttribute('href', '/stories/new');
  });

  it('STW-2 offers Begin for a verified empty view', async () => {
    let tag: string | null = null;
    server.use(
      http.get('*/api/stories/home', ({ request }) => {
        tag = request.headers.get('x-offscreen-owner');
        return HttpResponse.json({ view: 'begin', ...none });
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
      'offscreen.launch.user-1',
      JSON.stringify(launchRecord(id(7))),
    );
    answer({ view: 'begin', ...none });
    show();
    expect(
      await screen.findByRole('link', { name: 'Check status' }),
    ).toHaveAttribute('href', `/stories/launches/${id(7)}`);
    await waitFor(() =>
      expect(screen.queryByRole('status')).not.toBeInTheDocument(),
    );
    expect(link('Begin')).not.toBeInTheDocument();
    expect(screen.queryByText('No stories yet')).not.toBeInTheDocument();
    window.sessionStorage.clear();
  });

  it('STW-2 offers Continue into the sole story', async () => {
    answer({ view: 'continue', story: story(1), ...none });
    show();
    expect(
      await screen.findByRole('link', { name: 'Continue' }),
    ).toHaveAttribute('href', `/stories/${id(1)}`);
    expect(link('My Stories')).not.toBeInTheDocument();
    expect(link('New story')).toBeInTheDocument();
  });

  it('STW-2 offers My stories and lists starts in progress', async () => {
    answer({
      view: 'my-stories',
      launches: [
        { launchId: id(9), storyId: id(2), title: 'Held one', phase: 'held' },
      ],
      moreLaunches: true,
    });
    show();
    expect(
      await screen.findByRole('link', { name: 'My Stories' }),
    ).toHaveAttribute('href', '/stories');
    expect(link('Held one')).toHaveAttribute(
      'href',
      `/stories/launches/${id(9)}`,
    );
    expect(screen.getByText('On hold')).toBeInTheDocument();
    expect(screen.getByText(/More stories are being started/)).toBeVisible();
    expect(link('Continue')).not.toBeInTheDocument();
  });

  it('STW-28 renders the server-loaded view without reading again', () => {
    renderScoped(
      <HomeScreen
        userId="user-1"
        ownerTag={OWNER_TAG}
        initialHome={{ view: 'continue', story: story(1), ...none }}
      />,
    );
    expect(link('Continue')).toBeInTheDocument();
  });

  it.each([
    [
      'a server failure',
      () =>
        HttpResponse.json(
          { type: 'about:blank', status: 503, code: 'unavailable' },
          { status: 503 },
        ),
      2,
    ],
    ['a transport failure', () => HttpResponse.error(), 2],
    ['a refusal', () => new HttpResponse(null, { status: 404 }), 1],
    [
      'a refusal whose body breaks',
      () =>
        new HttpResponse(
          new ReadableStream({
            start(controller) {
              controller.error(new TypeError('incomplete'));
            },
          }),
          { status: 404 },
        ),
      1,
    ],
    ['a malformed body', () => HttpResponse.json({ view: 'begin' }), 1],
  ])(
    'STW-5 shows %s as unavailable, never as empty, and retries on request',
    async (_name, failure, attempts) => {
      let calls = 0;
      server.use(
        http.get('*/api/stories/home', () => {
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

      answer({ view: 'my-stories', ...none });
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(
        await screen.findByRole('link', { name: 'My Stories' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );
});
