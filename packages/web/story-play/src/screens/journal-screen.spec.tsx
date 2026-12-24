import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { held } from '../../test/fixtures/api';
import { scopedQueryClient } from '../../test/fixtures/scoped-query-client';
import { renderWithQuery } from '../../test/fixtures/render';
import { API, OWNER, problem, STORY } from '../../test/fixtures/story';
import { server } from '../../test/server';
import { storyKeys } from '../story-keys';
import { JournalScreen } from './journal-screen';

const entry = (number: number, preview: string) => ({
  number,
  preview,
  options: [],
  publishedAt: 'then',
});

const render = (client = scopedQueryClient()) =>
  renderWithQuery(<JournalScreen storyId={STORY} ownerTag={OWNER} />, client);

const serve = (answer: (cursor: string | null) => Response) => {
  server.use(
    http.get(`${API}/passages`, ({ request }) =>
      answer(new URL(request.url).searchParams.get('cursor')),
    ),
  );
};

const button = (name: string) => screen.getByRole('button', { name });

describe('Journal', () => {
  it('SPW-28 lists passages as the server returns them, each opening on its own page', async () => {
    serve(() =>
      HttpResponse.json({
        items: [
          {
            ...entry(2, 'The tide returns.'),
            options: [{ label: 'Wade in', risk: 'Cold' }, { label: 'Wait' }],
          },
          entry(1, 'The tide is out.'),
        ],
      }),
    );
    render();
    expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
    expect(screen.getByText('Wade in (Cold)')).toBeInTheDocument();
    expect(screen.getByText('Wait')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Wait' }),
    ).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(['Passage 2', 'Passage 1']);
    expect(
      screen.getByRole('link', { name: 'Open passage 1' }),
    ).toHaveAttribute('href', `/stories/${STORY}/history/1`);
  });

  it('SPW-30 returns to the current passage in one step, and names each entry for the way back', async () => {
    serve(() => HttpResponse.json({ items: [entry(3, 'x')] }));
    render();
    await screen.findByRole('link', { name: 'Open passage 3' });
    expect(
      screen.getByRole('link', { name: 'Back to the current passage' }),
    ).toHaveAttribute('href', `/stories/${STORY}`);
    expect(
      screen.getByRole('link', { name: 'Open passage 3' }).closest('li'),
    ).toHaveAttribute('id', 'entry-3');
  });

  it('SPW-28 loads older passages only when asked, keeping those shown through a failure', async () => {
    const asked: (string | null)[] = [];
    let older = () => problem(400, 'invalid_request') as Response;
    serve((before) => {
      asked.push(before);
      return before === null
        ? HttpResponse.json({ items: [entry(2, 'Newer.')], next: 'c1' })
        : older();
    });
    render();
    await screen.findByText('Newer.');
    expect(asked).toEqual([null]);
    await userEvent.click(button('Load older'));
    expect(
      await screen.findByText('The journal is unavailable right now.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Newer.')).toBeInTheDocument();
    older = () => HttpResponse.json({ items: [entry(1, 'Older.')] });
    await userEvent.click(button('Try again'));
    expect(await screen.findByText('Older.')).toBeInTheDocument();
    expect(asked).toEqual([null, 'c1', 'c1']);
    expect(
      screen.queryByRole('button', { name: 'Load older' }),
    ).not.toBeInTheDocument();
  });

  it('SPW-28 cannot be asked for older passages twice while they are read', async () => {
    const older = held(() => HttpResponse.json({ items: [] }));
    server.use(
      http.get(`${API}/passages`, ({ request }) =>
        request.url.includes('cursor')
          ? older.respond()
          : HttpResponse.json({ items: [entry(2, 'Newer.')], next: 'c1' }),
      ),
    );
    render();
    await screen.findByText('Newer.');
    await userEvent.click(button('Load older'));
    expect(button('Load older')).toBeDisabled();
    older.release();
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Load older' }),
      ).not.toBeInTheDocument();
    });
  });

  it('SPW-31 says there are no passages yet only for a successful empty read', async () => {
    serve(() => HttpResponse.json({ items: [] }));
    render();
    expect(
      screen.getByRole('status', { name: 'Loading the journal' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('There are no passages yet.'),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByText('There are no passages yet.'),
    ).toBeInTheDocument();
  });

  it('SPW-31 a failed journal is never shown as empty, and Try again reads it', async () => {
    let answer = () => problem(400, 'invalid_request') as Response;
    serve(() => answer());
    render();
    expect(
      await screen.findByText(/unavailable right now/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('There are no passages yet.'),
    ).not.toBeInTheDocument();
    answer = () => HttpResponse.json({ items: [entry(1, 'Back.')] });
    await userEvent.click(button('Try again'));
    expect(await screen.findByText('Back.')).toBeInTheDocument();
  });

  it('SPW-24 a refused story removes the journal', async () => {
    serve(() => problem(404, 'not_found'));
    render();
    expect(
      await screen.findByText('This story is not available.'),
    ).toBeInTheDocument();
  });

  it('SPW-24 a story already refused shows nothing of its journal', () => {
    serve(() => HttpResponse.json({ items: [entry(1, 'Secret.')] }));
    const client = scopedQueryClient();
    client.setQueryData(storyKeys.story(OWNER, STORY), { kind: 'refused' });
    render(client);
    expect(
      screen.getByText('This story is not available.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Secret.')).not.toBeInTheDocument();
  });
});
