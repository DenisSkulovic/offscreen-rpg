import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { JournalScreen } from '../src/screens/journal-screen';
import { PublicationScreen } from '../src/screens/publication-screen';
import { loadStoryView } from '../src/server';
import {
  API,
  ORIGIN,
  OWNER,
  problem,
  publication,
  renderWithQuery,
  STORY,
  view,
} from './fixtures';
import { server } from './server';

vi.mock('server-only', () => ({}));

const journal = () =>
  renderWithQuery(<JournalScreen storyId={STORY} ownerTag={OWNER} />);

const pages = (older: () => Response) =>
  http.get(`${API}/publications`, ({ request }) =>
    new URL(request.url).searchParams.get('cursor')
      ? older()
      : HttpResponse.json({
          publications: [publication(2, 'newer')],
          nextCursor: 'c1',
        }),
  );

describe('Journal', () => {
  it('SPW-28 pages newest first with inert historical options', async () => {
    server.use(
      pages(() =>
        HttpResponse.json({ publications: [publication(1, 'older')] }),
      ),
    );
    journal();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Load older' }),
    );
    expect(await screen.findByText('older')).toBeInTheDocument();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
    ).toEqual(['Passage 2', 'Passage 1']);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('SPW-24 clears every page when a later page is refused', async () => {
    let refusals = 0;
    server.use(
      pages(() => {
        refusals += 1;
        return problem(404, 'not_available');
      }),
    );
    journal();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Load older' }),
    );
    expect(
      await screen.findByText('This story is not available.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('newer')).not.toBeInTheDocument();
    // Removing the observed history must not start a read-and-refuse loop.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(refusals).toBe(1);
  });

  it('SPW-31 SPW-28 a failed older page is never shown as empty, keeps the newer rows and retries', async () => {
    let fail = true;
    server.use(
      pages(() =>
        fail
          ? problem(503, 'unavailable')
          : HttpResponse.json({ publications: [publication(1, 'older')] }),
      ),
    );
    journal();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Load older' }),
    );
    expect(
      await screen.findByText(
        'The journal is unavailable right now.',
        {},
        { timeout: 4_000 },
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('newer')).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('older')).toBeInTheDocument();
  });

  it('SPW-24 SPW-31 settles after a first page is refused', async () => {
    let reads = 0;
    server.use(
      http.get(`${API}/publications`, () => {
        reads += 1;
        return problem(404, 'not_available');
      }),
    );
    journal();
    expect(
      await screen.findByText('This story is not available.'),
    ).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(reads).toBeLessThanOrEqual(2);
  });

  it('SPW-31 distinguishes unavailable from empty', async () => {
    server.use(
      http.get(`${API}/publications`, () => problem(403, 'forbidden')),
    );
    journal();
    expect(
      await screen.findByText('The journal is unavailable right now.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('There are no passages yet.'),
    ).not.toBeInTheDocument();
  });

  it('SPW-30 keeps the loaded journal and links back to the place it left', async () => {
    let reads = 0;
    server.use(
      http.get(`${API}/publications`, ({ request }) => {
        reads += 1;
        return new URL(request.url).searchParams.get('cursor')
          ? HttpResponse.json({ publications: [publication(1, 'older')] })
          : HttpResponse.json({
              publications: [publication(2, 'newer')],
              nextCursor: 'c1',
            });
      }),
      http.get(`${API}/publications/1`, () =>
        HttpResponse.json(publication(1, 'older')),
      ),
    );
    const shown = journal();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Load older' }),
    );
    expect(await screen.findByText('older')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to the current passage' }),
    ).toHaveAttribute('href', `/stories/${STORY}`);
    const entry = screen.getByRole('link', { name: 'Open passage 1' });
    expect(entry.closest('li')).toHaveAttribute('id', 'entry-1');
    shown.unmount();

    // The participant opens the passage and comes back.
    const opened = render(
      <QueryClientProvider client={shown.client}>
        <PublicationScreen storyId={STORY} sequence="1" ownerTag={OWNER} />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByRole('link', { name: 'Journal' }),
    ).toHaveAttribute('href', `/stories/${STORY}/history#entry-1`);
    opened.unmount();
    const before = reads;
    render(
      <QueryClientProvider client={shown.client}>
        <JournalScreen storyId={STORY} ownerTag={OWNER} />
      </QueryClientProvider>,
    );
    expect(screen.getByText('older')).toBeInTheDocument();
    expect(screen.getByText('newer')).toBeInTheDocument();
    expect(reads).toBe(before);
  });

  it('SPW-29 shows one exact past passage', async () => {
    server.use(
      http.get(`${API}/publications/3`, () =>
        HttpResponse.json(publication(3, 'exact')),
      ),
    );
    renderWithQuery(
      <PublicationScreen storyId={STORY} sequence="3" ownerTag={OWNER} />,
    );
    expect(await screen.findByText('exact')).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('SPW-29 SPW-31 a failed past passage says it is unavailable, is never empty, and can be tried again', async () => {
    let fail = true;
    server.use(
      http.get(`${API}/publications/3`, () =>
        fail
          ? problem(503, 'unavailable')
          : HttpResponse.json(publication(3, 'exact')),
      ),
    );
    renderWithQuery(
      <PublicationScreen storyId={STORY} sequence="3" ownerTag={OWNER} />,
    );
    expect(
      await screen.findByText(
        'The passage is unavailable right now.',
        {},
        { timeout: 4_000 },
      ),
    ).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('exact')).toBeInTheDocument();
  });

  it('SPW-24 a refused past passage reads not available', async () => {
    server.use(
      http.get(`${API}/publications/3`, () => problem(404, 'not_available')),
    );
    renderWithQuery(
      <PublicationScreen storyId={STORY} sequence="3" ownerTag={OWNER} />,
    );
    expect(
      await screen.findByText('This passage is not available.'),
    ).toBeInTheDocument();
  });
});

describe('server story loader', () => {
  const input = {
    apiOrigin: ORIGIN,
    cookie: 'session=1',
    ownerTag: OWNER,
    storyId: STORY,
  };

  it('SPW-35 returns a valid story and nothing for a refusal', async () => {
    const story = view('a', null);
    server.use(http.get(API, () => HttpResponse.json(story)));
    await expect(loadStoryView(input)).resolves.toEqual(story);
    server.use(http.get(API, () => problem(404, 'not_available')));
    await expect(loadStoryView(input)).resolves.toBeUndefined();
  });
});
