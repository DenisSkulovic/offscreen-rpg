import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { JournalScreen } from '../src/screens/journal-screen';
import { PublicationScreen } from '../src/screens/publication-screen';
import {
  API,
  OWNER,
  passage,
  problem,
  renderWithQuery,
  STORY,
} from './fixtures';
import { server } from './server';

describe('Journal', () => {
  it('SPW-28 lists passages as the server returns them, each opening on its own page', async () => {
    server.use(
      http.get(`${API}/passages`, () =>
        HttpResponse.json({
          items: [
            {
              number: 2,
              preview: 'The tide returns.',
              options: [{ label: 'Wade in', risk: 'Cold' }, { label: 'Wait' }],
              publishedAt: 'then',
            },
            {
              number: 1,
              preview: 'The tide is out.',
              options: [],
              publishedAt: 'then',
            },
          ],
        }),
      ),
    );
    renderWithQuery(<JournalScreen storyId={STORY} ownerTag={OWNER} />);
    expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
    expect(screen.getByText('Wade in (Cold)')).toBeInTheDocument();
    expect(screen.getByText('Wait')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Wait' })).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Open passage 1' }),
    ).toHaveAttribute('href', `/stories/${STORY}/history/1`);
  });

  it('SPW-31 says there are no passages yet only for a successful empty read', async () => {
    server.use(
      http.get(`${API}/passages`, () => HttpResponse.json({ items: [] })),
    );
    renderWithQuery(<JournalScreen storyId={STORY} ownerTag={OWNER} />);
    expect(
      await screen.findByText('There are no passages yet.'),
    ).toBeInTheDocument();
  });

  it('SPW-31 a failed journal is never shown as empty', async () => {
    server.use(
      http.get(`${API}/passages`, () => problem(400, 'invalid_input')),
    );
    renderWithQuery(<JournalScreen storyId={STORY} ownerTag={OWNER} />);
    expect(
      await screen.findByText(/unavailable right now/),
    ).toBeInTheDocument();
    expect(screen.queryByText('There are no passages yet.')).toBeNull();
  });

  it('SPW-24 a refused story removes the journal', async () => {
    server.use(http.get(`${API}/passages`, () => problem(404, 'not_found')));
    renderWithQuery(<JournalScreen storyId={STORY} ownerTag={OWNER} />);
    expect(
      await screen.findByText('This story is not available.'),
    ).toBeInTheDocument();
  });

  it('SPW-29 a past passage shows its exact text and its options as inert text', async () => {
    server.use(
      http.get(`${API}/passages/1`, () =>
        HttpResponse.json(passage(1, 'The tide is <b>out</b>.')),
      ),
    );
    renderWithQuery(
      <PublicationScreen storyId={STORY} ownerTag={OWNER} sequence="1" />,
    );
    expect(
      await screen.findByText('The tide is <b>out</b>.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Walk away')).toBeInTheDocument();
  });
});
