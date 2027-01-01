import { scopedQueryClient } from '@offscreen/authn-web/testing';
import type { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { held, serveStory } from '../../test/fixtures/api';
import { commandState } from '../../test/fixtures/command';
import { pageTitle } from '../../test/fixtures/page';
import { promptState } from '../../test/fixtures/prompt';
import { renderWithQuery } from '../../test/fixtures/render';
import {
  API,
  OWNER,
  passage,
  problem,
  STORY,
  view,
} from '../../test/fixtures/story';
import { server } from '../../test/server';
import { CurrentStory } from '../components/current-story';
import { passagePagesOptions, storyViewOptions } from '../queries';
import { JournalScreen } from './journal-screen';
import { PublicationScreen } from './publication-screen';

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

/** A journal of passages 1 to `newest`, and what was asked of it. */
function serveJournal(newest: number, pageSize = 2) {
  const journal = { newest, older: [] as string[] };
  serve((before) => {
    if (before !== null) {
      journal.older.push(before);
    }
    const from = before === null ? journal.newest : Number(before) - 1;
    const numbers = Array.from(
      { length: Math.min(pageSize, from) },
      (_, index) => from - index,
    );
    const last = numbers.at(-1) ?? 1;
    return HttpResponse.json({
      items: numbers.map((number) => entry(number, 'x')),
      ...(last > 1 && { next: String(last) }),
    });
  });
  return journal;
}

/** The entry that the address of the page names. */
function nameEntry(hash: string) {
  window.history.replaceState(null, '', `#${hash}`);
  onTestFinished(() => {
    window.history.replaceState(null, '', '/');
  });
}

/** Opens the page of one past passage, and leaves it. */
async function readPastPassage(client: QueryClient, number: number) {
  serveStory(() => view(passage(2, 'Now.')));
  server.use(
    http.get(`${API}/passages/${String(number)}`, () =>
      HttpResponse.json(passage(number, 'Then.')),
    ),
  );
  const page = renderWithQuery(
    <PublicationScreen
      storyId={STORY}
      ownerTag={OWNER}
      sequence={String(number)}
    />,
    client,
  );
  await screen.findByText('Then.');
  page.unmount();
}

function journalLinkOfStoryPage(client: QueryClient) {
  renderWithQuery(
    <CurrentStory
      ownerTag={OWNER}
      view={view(passage(2, 'Now.'))}
      command={commandState()}
      headingRef={{ current: null }}
      connection="unavailable"
      reading={{
        offered: false,
        reached: true,
        settled: true,
        dismiss: vi.fn(),
      }}
      prompt={promptState()}
    />,
    client,
  );
  return screen.getByRole('link', { name: 'Journal' });
}

describe('Journal', () => {
  it('SPW-28 SPW-29 lists passages as the server returns them, each opening on its own page', async () => {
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

  it('SPW-113 SPW-114 lists an option in its tone, and one of an unknown style as plain', async () => {
    const style = { tone: 'violet', glow: false, symbol: 'mystery' };
    serve(() =>
      HttpResponse.json({
        items: [
          {
            ...entry(1, 'The tide is out.'),
            options: [
              { label: 'Listen', style },
              { label: 'Sing', style: { ...style, tone: 'ultraviolet' } },
            ],
          },
        ],
      }),
    );
    render();
    const listen = await screen.findByText('Listen');
    expect(listen.closest('[data-slot="toned-item"]')).toHaveAttribute(
      'data-tone',
      'violet',
    );
    const sing = screen.getByText('Sing');
    expect(sing.closest('[data-slot="toned-item"]')).toBeNull();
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

  it('SPW-28 SPW-63 loads older passages only when asked, keeping those shown through a failure', async () => {
    const asked: string[] = [];
    let older = () => problem(400, 'invalid_request') as Response;
    serve((before) => {
      if (before !== null) {
        asked.push(before);
      }
      return before === null
        ? HttpResponse.json({ items: [entry(2, 'Newer.')], next: 'c1' })
        : older();
    });
    render();
    await screen.findByText('Newer.');
    expect(asked).toEqual([]);
    await userEvent.click(button('Load older'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^Older passages could not be loaded\.$/,
    );
    expect(screen.getByText('Newer.')).toBeInTheDocument();
    expect(button('Load older')).toHaveFocus();
    older = () => HttpResponse.json({ items: [entry(1, 'Older.')] });
    await userEvent.click(button('Load older'));
    expect(await screen.findByText('Older.')).toBeInTheDocument();
    expect(asked).toEqual(['c1', 'c1']);
    expect(
      screen.queryByRole('button', { name: 'Load older' }),
    ).not.toBeInTheDocument();
  });

  it('SPW-28 reads the journal again at a visit, however recently it was read', async () => {
    let items = [entry(1, 'The tide is out.')];
    serve(() => HttpResponse.json({ items }));
    const { client, unmount } = render();
    await screen.findByText('The tide is out.');
    unmount();
    items = [entry(2, 'The tide returns.'), ...items];
    render(client);
    expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
  });

  it('SPW-66 still shows the older passages after a long read elsewhere', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    serve((before) =>
      HttpResponse.json(
        before === null
          ? { items: [entry(2, 'Newer.')], next: 'c1' }
          : { items: [entry(1, 'Older.')] },
      ),
    );
    const { client, unmount } = render();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Load older' }),
    );
    await screen.findByText('Older.');
    unmount();
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    render(client);
    await screen.findByText('Newer.');
    expect(screen.getByText('Older.')).toBeInTheDocument();
  });

  it('SPW-66 the journal link of the story page leads to the passage read last', async () => {
    const client = scopedQueryClient();
    await readPastPassage(client, 1);
    expect(journalLinkOfStoryPage(client)).toHaveAttribute(
      'href',
      `/stories/${STORY}/history#entry-1`,
    );
  });

  it('SPW-66 after a visit to the journal that link still leads there', async () => {
    serve(() => HttpResponse.json({ items: [entry(1, 'The tide is out.')] }));
    const client = scopedQueryClient();
    await readPastPassage(client, 1);
    const journal = render(client);
    await screen.findByText('The tide is out.');
    journal.unmount();
    expect(journalLinkOfStoryPage(client)).toHaveAttribute(
      'href',
      `/stories/${STORY}/history#entry-1`,
    );
  });

  it('SPW-30 reads older passages up to the entry that the address names, and shows it', async () => {
    const scrolled = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    const journal = serveJournal(10);
    nameEntry('entry-3');
    render();
    await screen.findByRole('link', { name: 'Open passage 3' });
    await waitFor(() => {
      expect(scrolled.mock.contexts.at(-1)).toHaveProperty('id', 'entry-3');
    });
    expect(journal.older).toEqual(['9', '7', '5']);
  });

  it('SPW-66 keeps the entry at the reader’s place when a passage was published between two visits', async () => {
    const journal = serveJournal(4);
    const { client, unmount } = render();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Load older' }),
    );
    await screen.findByRole('link', { name: 'Open passage 1' });
    unmount();
    journal.newest = 5;
    nameEntry('entry-1');
    // As in a browser, going to an entry leaves the page away from its top.
    const scrolled = vi
      .spyOn(HTMLElement.prototype, 'scrollIntoView')
      .mockImplementation(() => {
        vi.stubGlobal('scrollY', 500);
      });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    render(client);
    await screen.findByRole('link', { name: 'Open passage 5' });
    await screen.findByRole('link', { name: 'Open passage 1' });
    await waitFor(() => {
      expect(scrolled.mock.contexts.at(-1)).toBe(
        document.getElementById('entry-1'),
      );
    });
  });

  it('SPW-30 reads no further on the way to an entry after a read that failed', async () => {
    let asked = 0;
    serve((before) => {
      if (before === null) {
        return HttpResponse.json({ items: [entry(9, 'Newer.')], next: '9' });
      }
      asked += 1;
      return problem(400, 'invalid_request');
    });
    nameEntry('entry-1');
    const { client } = render();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Older passages could not be loaded.',
    );
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });
    expect(asked).toBe(1);
  });

  it('SPW-30 reads at most 25 pages on the way to an entry', async () => {
    const journal = serveJournal(100, 1);
    nameEntry('entry-1');
    render();
    // By id while it grows: asking by role reads the whole list at each page.
    await waitFor(() => {
      expect(document.getElementById('entry-76')).toBeInTheDocument();
    });
    expect(journal.older).toHaveLength(24);
    expect(button('Load older')).toBeInTheDocument();
  });

  it.each(['entry-0', 'entry-11', 'entry-x', 'elsewhere'])(
    'SPW-30 reads nothing older for an address that names %s',
    async (hash) => {
      const journal = serveJournal(10);
      nameEntry(hash);
      const { client } = render();
      await screen.findByRole('link', { name: 'Open passage 10' });
      expect(client.isFetching()).toBe(0);
      expect(journal.older).toEqual([]);
    },
  );

  it.todo(
    'SPW-137 finds the journal where a reader who only scrolled it left it',
  );

  it('SPW-28 SPW-77 cannot be asked for older passages twice while they are read, keeps the focus, and gives it to the list at the end', async () => {
    const older = held(() => HttpResponse.json({ items: [] }));
    let asked = 0;
    server.use(
      http.get(`${API}/passages`, ({ request }) => {
        if (!request.url.includes('cursor')) {
          return HttpResponse.json({ items: [entry(2, 'Newer.')], next: 'c1' });
        }
        asked += 1;
        return older.respond();
      }),
    );
    render();
    await screen.findByText('Newer.');
    await userEvent.click(button('Load older'));
    await userEvent.click(button('Load older'));
    expect(button('Load older')).toHaveFocus();
    older.release();
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Load older' }),
      ).not.toBeInTheDocument();
    });
    expect(asked).toBe(1);
    expect(screen.getByRole('list', { name: 'Passages' })).toHaveFocus();
  });

  it('SPW-63 keeps the passages when a later read fails, and says so', async () => {
    let answer = () =>
      HttpResponse.json({ items: [entry(1, 'Kept.')] }) as Response;
    serve(() => answer());
    const { client } = render();
    await screen.findByText('Kept.');
    answer = () => problem(400, 'invalid_request');
    act(() => {
      client.invalidateQueries().catch(() => undefined);
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The journal could not be refreshed.',
    );
    expect(screen.getByText('Kept.')).toBeInTheDocument();
    answer = () => HttpResponse.json({ items: [entry(1, 'Back.')] });
    await userEvent.click(button('Try again'));
    expect(await screen.findByText('Back.')).toBeInTheDocument();
  });

  it('SPW-31 SPW-52 says there are no passages yet only for a successful empty read', async () => {
    serve(() => HttpResponse.json({ items: [] }));
    render();
    expect(screen.getByText('Loading the journal')).toBeInTheDocument();
    expect(pageTitle()).toBe('Journal');
    expect(
      screen.queryByText('There are no passages yet.'),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByText('There are no passages yet.'),
    ).toBeInTheDocument();
  });

  it('SPW-63 SPW-52 a failed journal is never shown as empty, and Try again reads it', async () => {
    serve(() => problem(400, 'invalid_request'));
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The journal could not be loaded.',
    );
    expect(pageTitle()).toBe('Journal');
    expect(
      screen.queryByText('There are no passages yet.'),
    ).not.toBeInTheDocument();
    const read = held(() => HttpResponse.json({ items: [entry(1, 'Back.')] }));
    server.use(http.get(`${API}/passages`, read.respond));
    const again = button('Try again');
    await userEvent.click(again);
    expect(again).toHaveFocus();
    read.release();
    expect(await screen.findByText('Back.')).toBeInTheDocument();
  });

  it('SPW-24 SPW-79 SPW-52 a refused story removes the journal', async () => {
    serve(() => problem(404, 'not_found'));
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This story is not available.',
    );
    expect(pageTitle()).toBe('Journal');
  });

  it('SPW-24 a story already refused shows nothing of its journal', async () => {
    serve(() => HttpResponse.json({ items: [entry(1, 'Secret.')] }));
    const client = scopedQueryClient();
    serveStory(() => problem(404, 'not_found'));
    await client.query(storyViewOptions(OWNER, STORY));
    render(client);
    expect(
      screen.getByText('This story is not available.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Secret.')).not.toBeInTheDocument();
  });

  // Not built: only a read of the story itself ends its refusal.
  it.fails('SPW-82 is shown again once the server answers it', async () => {
    serve(() => HttpResponse.json({ items: [entry(1, 'Mine again.')] }));
    const client = scopedQueryClient();
    serveStory(() => problem(404, 'not_found'));
    await client.query(storyViewOptions(OWNER, STORY));
    render(client);
    await waitFor(() => {
      expect(
        client.getQueryData(passagePagesOptions(OWNER, STORY).queryKey)
          ?.pages[0]?.kind,
      ).toBe('page');
    });
    expect(screen.getByText('Mine again.')).toBeInTheDocument();
  });
});
