import { screen } from '@testing-library/react';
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
