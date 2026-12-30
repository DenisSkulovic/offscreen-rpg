import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Passage } from '@offscreen/story-play/schemas';
import { servePost, serveStory } from '../../test/fixtures/api';
import { isAfter, pageTitle } from '../../test/fixtures/page';
import { renderWithQuery } from '../../test/fixtures/render';
import {
  API,
  baseOf,
  CAVE,
  looks,
  OWNER,
  passage,
  problem,
  STORY,
  surroundings,
  uuid,
} from '../../test/fixtures/story';
import { server } from '../../test/server';
import { passageOptions, storyViewOptions } from '../queries';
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

  it('SPW-117 a past passage offers its pictures too', async () => {
    serve(() => ({
      ...passage(1, 'The tide is out.'),
      pictures: [
        {
          number: 1,
          shape: 'square',
          title: 'The gate',
          state: 'offered',
          canAsk: true,
        },
      ],
    }));
    render();
    expect(
      await screen.findByRole('button', { name: 'The gate' }),
    ).toBeEnabled();
  });

  it('SPW-29 SPW-52 shows its exact text, and its options and their risk as inert text', async () => {
    server.use(
      http.get(`${API}/passages/3`, () =>
        HttpResponse.json(passage(3, 'The tide is <b>out</b>.')),
      ),
    );
    render('3');
    expect(screen.getByText('Loading the passage')).toBeInTheDocument();
    expect(pageTitle()).toBe('Past passage');
    expect(
      await screen.findByText('The tide is <b>out</b>.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(
      within(
        screen.getByRole('list', { name: 'Options offered then' }),
      ).getByText('Walk away (Costly)'),
    ).toBeInTheDocument();
    expect(pageTitle()).toBe('Past passage');
  });

  it('SPW-132 the page of the passage that ended the story says so', async () => {
    serve(() => ({ ...passage(1, 'All is still.'), options: [], ends: true }));

    render();

    expect(
      await screen.findByText('The story ended here.'),
    ).toBeInTheDocument();
  });

  it('SPW-113 shows an option in its tone, as text', async () => {
    serve(() => ({
      ...passage(1, 'x'),
      options: [
        {
          label: 'Rest',
          style: { tone: 'green', glow: false, symbol: 'rest' },
        },
      ],
    }));
    render();
    const rest = await screen.findByText('Rest');
    expect(rest.closest('[data-slot="toned-item"]')).toHaveAttribute(
      'data-tone',
      'green',
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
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
    'SPW-64 reads nothing for the passage number %s',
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

  it('SPW-64 SPW-79 SPW-52 a missing passage reads as not available', async () => {
    serve(() => problem(404, 'not_found'));
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This passage is not available.',
    );
    expect(pageTitle()).toBe('Past passage');
  });

  it('SPW-24 shows nothing of a story already refused', async () => {
    serve(() => passage(1, 'Secret.'));
    const client = scopedQueryClient();
    serveStory(() => problem(404, 'not_found'));
    await client.query(storyViewOptions(OWNER, STORY));
    render('1', client);
    expect(
      screen.getByText('This passage is not available.'),
    ).toBeInTheDocument();
  });

  // Not built: only a read of the story itself ends its refusal.
  it.fails(
    'SPW-82 shows the passage again once the server answers it',
    async () => {
      serve(() => passage(1, 'Mine again.'));
      const client = scopedQueryClient();
      serveStory(() => problem(404, 'not_found'));
      await client.query(storyViewOptions(OWNER, STORY));
      render('1', client);
      await waitFor(() => {
        expect(
          client.getQueryData(passageOptions(OWNER, STORY, 1).queryKey)?.kind,
        ).toBe('passage');
      });
      expect(screen.getByText('Mine again.')).toBeInTheDocument();
    },
  );

  it('SPW-63 SPW-52 an outage says what could not be loaded, and is retried by asking', async () => {
    let answer: Passage | undefined = undefined;
    serve(() => answer ?? problem(400, 'invalid_request'));
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The passage could not be loaded.',
    );
    expect(pageTitle()).toBe('Past passage');
    const retry = screen.getByRole('button', { name: 'Try again' });
    answer = passage(1, 'The tide is out.');
    await userEvent.click(retry);
    expect(await screen.findByText('The tide is out.')).toBeInTheDocument();
  });

  it('SPW-52 another passage starts at loading, not at the failure before', async () => {
    serve(() => problem(400, 'invalid_request'));
    server.use(http.get(`${API}/passages/2`, () => delay('infinite')));
    const view = render();
    await screen.findByRole('alert');
    view.rerender(
      <PublicationScreen storyId={STORY} ownerTag={OWNER} sequence="2" />,
    );
    expect(await screen.findByText('Loading the passage')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('SPW-63 keeps the passage when a later read fails, and says so', async () => {
    let answer: () => Passage | Response = () => passage(1, 'Old words.');
    serve(() => answer());
    const { client } = render();
    await screen.findByText('Old words.');
    answer = () => problem(400, 'invalid_request');
    act(() => {
      client.invalidateQueries().catch(() => undefined);
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The passage could not be refreshed.',
    );
    expect(screen.getByText('Old words.')).toBeInTheDocument();
  });

  it('SPW-47 SPW-74 offers the request on a past passage, asks and shows it pending after reading it again', async () => {
    let past = illustrated({ state: 'none' });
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
    expect(sent.map((call) => call.body)).toEqual([null]);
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
    const client = scopedQueryClient();
    await client.query(passageOptions(OWNER, STORY, 1));
    render('1', client);
    expect(await screen.findByText('Illustration pending')).toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(4000));
    const image = await screen.findByRole('img', {
      name: 'Illustration of passage 1',
    });
    expect(isAfter(image, screen.getByText('Walk away (Costly)'))).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(screen.queryByText('Illustration pending')).not.toBeInTheDocument();
    expect(reads).toBe(2);
  });

  it('SPW-39 SPW-105 has the look that the passage was published with, without a fade', async () => {
    serve(() => ({ ...passage(1, 'The tide is out.'), scene: CAVE }));
    render();
    await screen.findByText('The tide is out.');
    expect(looks().map(baseOf)).toEqual([CAVE.base]);
    expect(looks()[0]?.className).not.toContain('animate-in');
    const sheet = screen.getByRole('article').closest('.bg-background');
    expect(sheet).toContainElement(link('Journal'));
    expect(sheet).not.toContainElement(surroundings());
  });

  it.todo('SPW-103 a past passage names the Storyteller that wrote it');
});
