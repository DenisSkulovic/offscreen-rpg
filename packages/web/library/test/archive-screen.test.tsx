import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { ArchiveScreen, type ArchiveSelection } from '../src';
import { server } from './server';

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STORY = id(1);
const OLD = id(11);
const HEAD = id(12);
const KEPT = id(21);
const GONE = id(22);

const summary = (documentId: string, path: string) => ({
  documentId,
  versionId: id(31),
  path,
  title: path,
  mediaType: 'text/plain',
  labels: [],
  utf8Bytes: 4,
});
const passage = (publicationId: string, sequence: number) => ({
  id: publicationId,
  sequence,
  passageOrdinal: sequence,
  paragraphs: [{ id: 'p', text: 'x' }],
  offeredIntentions: [{ ordinal: 0, label: 'Go' }],
});
const text = (documentId: string, body: string) => ({
  publicationId: OLD,
  edition: 1,
  documentId,
  versionId: id(31),
  path: 'notes/a.txt',
  text: body,
  start: 0,
  end: body.length,
});
const notFound = () =>
  HttpResponse.json(
    { type: 'about:blank', status: 404, code: 'not_available' },
    { status: 404 },
  );

let owners: (string | null)[];

beforeEach(() => {
  owners = [];
  window.history.replaceState(null, '', `/stories/${STORY}/archive`);
  server.use(
    http.get('*/api/stories/:story/publications', () =>
      HttpResponse.json({
        publications: [passage(HEAD, 2), passage(OLD, 1)],
      }),
    ),
    http.get('*/api/stories/:story/archive', ({ request }) => {
      owners.push(request.headers.get('X-Offscreen-Owner'));
      const asked =
        new URL(request.url).searchParams.get('publicationId') ?? HEAD;
      return HttpResponse.json({
        publicationId: asked,
        edition: asked === OLD ? 1 : 2,
        items: [
          summary(KEPT, 'notes/a.txt'),
          ...(asked === OLD ? [summary(GONE, 'notes/deleted.txt')] : []),
        ],
      });
    }),
    http.get('*/archive/:publication/documents/:document/history', () =>
      HttpResponse.json({ versions: [] }),
    ),
  );
});

function show(initial: ArchiveSelection = {}) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ArchiveScreen storyId={STORY} ownerTag={OWNER_TAG} initial={initial} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const open = (name: string) => screen.findByRole('button', { name });
const query = () => new URL(window.location.href).searchParams;

describe('archive screen', () => {
  it('LW-3 LW-7 keeps a historical selection although a newer head exists', async () => {
    show({ publication: OLD });
    await screen.findByText('Exact edition 1');
    // Once the passage list has loaded, the old checkpoint shows as its passage.
    await waitFor(() =>
      expect(
        screen.getByRole('combobox', { name: 'Publication' }),
      ).toHaveTextContent('Passage 1 (publication 1)'),
    );
    expect(query().get('publication')).toBe(OLD);
    expect(owners).toEqual([OWNER_TAG]);
  });

  it('LW-2 LW-3 resolves latest to a concrete publication and reaches a deleted document earlier', async () => {
    server.use(
      http.get('*/archive/:publication/documents/:document', () =>
        HttpResponse.json(text(GONE, 'long gone')),
      ),
    );
    const user = show();
    await screen.findByText('Exact edition 2');
    expect(query().get('publication')).toBe(HEAD);
    expect(screen.queryByRole('button', { name: 'deleted.txt' })).toBeNull();
    await user.click(
      await screen.findByRole('combobox', { name: 'Publication' }),
    );
    await user.click(
      await screen.findByRole('option', { name: /publication 1/ }),
    );
    await user.click(await open('deleted.txt'));
    expect(await screen.findByText('long gone')).toBeInTheDocument();
    expect(query().get('document')).toBe(GONE);
  });

  it('LW-14 clears the display on a 404', async () => {
    server.use(
      http.get('*/archive/:publication/documents/:document', ({ params }) =>
        params.document === KEPT
          ? HttpResponse.json(text(KEPT, 'secret body'))
          : notFound(),
      ),
    );
    const user = show({ publication: OLD });
    await user.click(await open('a.txt'));
    await screen.findByText('secret body');
    await user.click(await open('deleted.txt'));
    await screen.findByText('This is not available.');
    expect(screen.queryByText('secret body')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Documents' })).toBeNull();
  });

  it('LW-15 never lets a late response for one selection replace another', async () => {
    server.use(
      http.get(
        '*/archive/:publication/documents/:document',
        async ({ params }) => {
          if (params.document === KEPT) {
            await delay(80);
            return HttpResponse.json(text(KEPT, 'slow A'));
          }
          return HttpResponse.json(text(GONE, 'fast B'));
        },
      ),
    );
    const user = show({ publication: OLD });
    await user.click(await open('a.txt'));
    await user.click(await open('deleted.txt'));
    await screen.findByText('fast B');
    await delay(150);
    expect(screen.queryByText('slow A')).toBeNull();
    expect(screen.getByText('fast B')).toBeInTheDocument();
  });

  it('LW-11 LW-19 shows loading, never empty, and sends only reads', async () => {
    const methods: string[] = [];
    server.events.on('request:start', ({ request }) => {
      methods.push(request.method);
    });
    show({ publication: OLD });
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByText(/no documents/i)).toBeNull();
    await screen.findByRole('button', { name: 'a.txt' });
    expect(new Set(methods)).toEqual(new Set(['GET']));
    server.events.removeAllListeners();
  });

  it('LW-12 a failed documents read is an alert with a retry', async () => {
    let fail = true;
    server.use(
      http.get('*/api/stories/:story/archive', () =>
        fail
          ? HttpResponse.json(
              { type: 'about:blank', status: 503, code: 'unavailable' },
              { status: 503 },
            )
          : HttpResponse.json({
              publicationId: OLD,
              edition: 1,
              items: [summary(KEPT, 'notes/a.txt')],
            }),
      ),
    );
    const user = show({ publication: OLD });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(await open('a.txt')).toBeInTheDocument();
  });

  it.fails('LW-5 renders by media type, not by file name', async () => {
    server.use(
      http.get('*/api/stories/:story/archive', () =>
        HttpResponse.json({
          publicationId: OLD,
          edition: 1,
          items: [
            { ...summary(KEPT, 'notes/a.txt'), mediaType: 'text/markdown' },
          ],
        }),
      ),
      http.get('*/archive/:publication/documents/:document', () =>
        HttpResponse.json(text(KEPT, '# Heading')),
      ),
    );
    const user = show({ publication: OLD });
    await user.click(await open('a.txt'));
    expect(
      await screen.findByRole('heading', { name: 'Heading' }),
    ).toBeInTheDocument();
  });

  it.fails('LW-8 each selection is a history entry', async () => {
    const before = window.history.length;
    const user = show({ publication: OLD });
    await user.click(await open('a.txt'));
    expect(window.history.length).toBeGreaterThan(before);
  });

  it('LW-13 an empty publication says so', async () => {
    server.use(
      http.get('*/api/stories/:story/archive', () =>
        HttpResponse.json({ publicationId: OLD, edition: 1, items: [] }),
      ),
    );
    show({ publication: OLD });
    expect(await screen.findByText(/no documents/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /story/i })).toBeInTheDocument();
  });

  it.fails(
    'LW-14 an invalid address is not available, with no retry',
    async () => {
      server.use(
        http.get('*/api/stories/:story/archive', () =>
          HttpResponse.json(
            { type: 'about:blank', status: 400, code: 'invalid_request' },
            { status: 400 },
          ),
        ),
      );
      show({ publication: 'not-an-id' });
      expect(await screen.findByText(/not available/i)).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /try again|retry/i }),
      ).toBeNull();
    },
  );

  it.todo('LW-6 a spoiler-sensitive version stays hidden until revealed');
  it.todo('LW-10 the first view is read on the server');
  it.todo('LW-16 publications, documents and versions are read in pages');
  it.todo(
    'LW-17 one heading outline, current marked, operable at 320 px (browser suite)',
  );
});
