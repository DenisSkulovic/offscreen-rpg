import { useInfiniteQuery } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  entry,
  gate,
  GONE,
  KEPT,
  OWNER_TAG,
  recordRequests,
  refusal,
  serveArchive,
  serveSetup,
  STORY,
} from '../../test/fixtures/archive';
import { renderWithClient, returnToWindow } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { browserArchive, documentsOptions } from '../queries';
import { DocumentList } from './document-list';

function Region({ passage }: Readonly<{ passage: number }>) {
  const documents = useInfiniteQuery(
    documentsOptions(browserArchive(STORY, OWNER_TAG), passage),
  );
  return (
    <DocumentList
      storyId={STORY}
      passage={passage}
      open={undefined}
      documents={documents}
    />
  );
}
const show = (passage = 2) => renderWithClient(<Region passage={passage} />);
const region = () => screen.getByRole('navigation', { name: 'Documents' });
const libraryAnswers = (answer: () => Response | Promise<Response>) => {
  server.use(http.get('*/passages/:number/library', answer));
};

beforeEach(serveArchive);

describe('documents region', () => {
  it('LW-4 LW-7 lists the documents of passage 0', async () => {
    serveSetup([], 'notes/a.txt');
    const sent = recordRequests();
    show(0);
    expect(await screen.findByText('a.txt')).toBeVisible();
    expect(new Set(sent)).toEqual(
      new Set([`/api/stories/${STORY}/passages/0/library`]),
    );
    expect(
      within(region()).getByRole('heading', { name: 'Documents' }),
    ).toBeVisible();
  });

  it('LW-11 shows loading, never empty, and then that there are none', async () => {
    const answer = gate();
    libraryAnswers(async () => {
      await answer.opened;
      return HttpResponse.json({ items: [] });
    });
    show();
    expect(await screen.findByText('Loading the documents')).toBeVisible();
    expect(
      screen.queryByText(/There are no documents/),
    ).not.toBeInTheDocument();
    answer.open();
    await screen.findByText(/There are no documents/);
  });

  it('LW-13 a passage with nothing to show says so, and not that there is nothing', async () => {
    libraryAnswers(() => HttpResponse.json({ items: [] }));
    show();
    expect(
      await screen.findByText(/There are no documents to show at this passage/),
    ).toBeVisible();
  });

  it('LW-12 a failed read is an alert with a retry', async () => {
    let fail = true;
    libraryAnswers(() =>
      fail
        ? refusal(503, 'writing_unavailable')
        : HttpResponse.json({ items: [entry(KEPT, 'notes/a.txt')] }),
    );
    show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The documents could not be loaded.');
    fail = false;
    await userEvent.click(
      within(alert).getByRole('button', { name: 'Try again' }),
    );
    expect(await screen.findByText('a.txt')).toBeVisible();
  });

  it('LW-11 LW-12 Try again keeps the focus while the documents are read again, and another passage starts at loading', async () => {
    libraryAnswers(() => refusal(409, 'writing_unavailable'));
    const view = show();
    const again = await screen.findByRole('button', { name: 'Try again' });
    libraryAnswers(async () => {
      await delay('infinite');
      return HttpResponse.error();
    });
    await userEvent.click(again);
    await waitFor(() => {
      expect(again).toHaveAttribute('aria-disabled', 'true');
    });
    expect(again).toHaveFocus();
    view.rerender(<Region passage={1} />);
    expect(screen.getByText('Loading the documents')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.fails(
    'LW-36 the focus stays in the documents when Try again succeeds',
    async () => {
      libraryAnswers(() => refusal(409, 'writing_unavailable'));
      show();
      const again = await screen.findByRole('button', { name: 'Try again' });
      libraryAnswers(() =>
        HttpResponse.json({ items: [entry(KEPT, 'notes/a.txt')] }),
      );
      await userEvent.click(again);
      await screen.findByRole('link', { name: 'a.txt' });
      const region = screen.getByRole('navigation', { name: 'Documents' });
      expect(region.contains(document.activeElement)).toBe(true);
    },
  );

  it('LW-16 LW-28 documents are read in pages the reader extends, and after the last one the focus is on their heading', async () => {
    server.use(
      http.get('*/passages/:number/library', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        return cursor
          ? HttpResponse.json({ items: [entry(GONE, 'notes/more.txt')] })
          : HttpResponse.json({
              items: [entry(KEPT, 'notes/a.txt')],
              next: 'notes/a.txt',
            });
      }),
    );
    show();
    await screen.findByText('a.txt');
    expect(screen.queryByText('more.txt')).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'More documents' }),
    );
    expect(await screen.findByText('more.txt')).toBeVisible();
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Documents' })).toHaveFocus();
    });
  });

  it('LW-29 keeps what is listed when a further page fails', async () => {
    server.use(
      http.get('*/passages/:number/library', ({ request }) =>
        new URL(request.url).searchParams.has('cursor')
          ? refusal(409, 'writing_unavailable')
          : HttpResponse.json({
              items: [entry(KEPT, 'notes/a.txt')],
              next: 'notes/a.txt',
            }),
      ),
    );
    show();
    await userEvent.click(
      await screen.findByRole('button', { name: 'More documents' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'More documents could not be loaded.',
    );
    expect(screen.getByRole('link', { name: 'a.txt' })).toBeVisible();
  });

  it('LW-31 a list whose further page failed is not read again when the reader comes back', async () => {
    server.use(
      http.get('*/passages/:number/library', ({ request }) =>
        new URL(request.url).searchParams.has('cursor')
          ? refusal(409, 'writing_unavailable')
          : HttpResponse.json({
              items: [entry(KEPT, 'notes/a.txt')],
              next: 'notes/a.txt',
            }),
      ),
    );
    show();
    await userEvent.click(
      await screen.findByRole('button', { name: 'More documents' }),
    );
    await screen.findByRole('alert');
    const sent = recordRequests();
    returnToWindow();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent).toEqual([]);
  });
});
