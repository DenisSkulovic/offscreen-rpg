import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Passage } from '@offscreen/story-play/schemas';
import { servePost } from '../../test/fixtures/api';
import { scopedQueryClient } from '../../test/fixtures/scoped-query-client';
import { renderWithQuery } from '../../test/fixtures/render';
import {
  API,
  OWNER,
  passage,
  problem,
  STORY,
  uuid,
} from '../../test/fixtures/story';
import { server } from '../../test/server';
import { storyKeys } from '../story-keys';
import { PublicationScreen } from './publication-screen';

const illustrated = (illustration: Passage['illustration']): Passage => ({
  ...passage(1, 'The tide is out.'),
  ...(illustration && { illustration }),
});

const serve = (answer: () => Passage | Response) => {
  server.use(
    http.get(`${API}/passages/1`, () => {
      const read = answer();
      return read instanceof Response ? read : HttpResponse.json(read);
    }),
  );
};

const render = (sequence = '1', client = scopedQueryClient()) =>
  renderWithQuery(
    <PublicationScreen storyId={STORY} ownerTag={OWNER} sequence={sequence} />,
    client,
  );

const link = (name: string) => screen.getByRole('link', { name });

describe('past passage', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('SPW-29 shows its exact text and its options as inert text', async () => {
    server.use(
      http.get(`${API}/passages/3`, () =>
        HttpResponse.json(passage(3, 'The tide is <b>out</b>.')),
      ),
    );
    render('3');
    expect(
      await screen.findByText('The tide is <b>out</b>.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Walk away (Costly)')).toBeInTheDocument();
  });

  it('SPW-30 returns to its journal entry, or to the current passage', () => {
    serve(() => passage(1, 'x'));
    render();
    expect(link('Journal')).toHaveAttribute(
      'href',
      `/stories/${STORY}/history#entry-1`,
    );
    expect(link('Back to the current passage')).toHaveAttribute(
      'href',
      `/stories/${STORY}`,
    );
  });

  it.each(['0', 'first'])(
    'SPW-24 reads nothing for the passage number %s',
    (sequence) => {
      const { client } = render(sequence);
      expect(
        screen.getByText('This passage is not available.'),
      ).toBeInTheDocument();
      expect(client.isFetching()).toBe(0);
      expect(link('Journal')).toHaveAttribute(
        'href',
        `/stories/${STORY}/history`,
      );
    },
  );

  it('SPW-24 a missing passage reads as not available', async () => {
    serve(() => problem(404, 'not_found'));
    render();
    expect(
      await screen.findByText('This passage is not available.'),
    ).toBeInTheDocument();
  });

  it('SPW-24 shows nothing of a story already refused', () => {
    serve(() => passage(1, 'Secret.'));
    const client = scopedQueryClient();
    client.setQueryData(storyKeys.story(OWNER, STORY), { kind: 'refused' });
    render('1', client);
    expect(
      screen.getByText('This passage is not available.'),
    ).toBeInTheDocument();
  });

  it('SPW-24 an outage is retried by asking', async () => {
    let answer: Passage | undefined = undefined;
    serve(() => answer ?? problem(400, 'invalid_request'));
    render();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    answer = passage(1, 'The tide is out.');
    await userEvent.click(retry);
    expect(await screen.findByText('The tide is out.')).toBeInTheDocument();
  });

  it('SPW-47 offers the request on a past passage, sends its maximum and shows it pending after reading it again', async () => {
    let past = illustrated({ state: 'none', maximum: '40000' });
    serve(() => past);
    const sent = servePost('passages/1/illustration', () => {
      past = illustrated({ state: 'pending' });
      return HttpResponse.json(
        { illustrationId: uuid(9), replayed: false },
        { status: 202 },
      );
    });
    render();
    const button = await screen.findByRole('button', {
      name: 'Illustrate this passage',
    });
    expect(document.body).not.toHaveTextContent(/\$/);
    await waitFor(() => {
      expect(button).toBeEnabled();
    });
    await userEvent.click(button);
    expect(await screen.findByText('Illustration pending')).toBeVisible();
    expect(sent.map((call) => call.body)).toEqual([{ maximum: '40000' }]);
  });

  it('SPW-48 reads a past passage again while its illustration is pending, and stops once it is shown', async () => {
    // Real time keeps passing, so the screen settles; the wait between two reads is skipped.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let reads = 0;
    serve(() => {
      reads += 1;
      return illustrated(
        reads === 1
          ? { state: 'pending' }
          : { state: 'shown', width: 64, height: 32 },
      );
    });
    render();
    expect(await screen.findByText('Illustration pending')).toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(
      await screen.findByRole('img', { name: 'Illustration of passage 1' }),
    ).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(screen.queryByText('Illustration pending')).not.toBeInTheDocument();
    expect(reads).toBe(2);
  });
});
