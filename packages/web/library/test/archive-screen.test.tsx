import {
  type DehydratedState,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ArchiveScreen } from '../src';
import { loadArchive } from '../src/server';
import { server } from './server';

vi.mock('server-only', () => ({}));

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STORY = id(1);
const OLD = id(11);
const HEAD = id(12);
const KEPT = id(21);
const GONE = id(22);
const VERSION = id(31);
const EARLIER = id(32);
const ARCHIVE = `/stories/${STORY}/archive`;

const summary = (documentId: string, path: string) => ({
  documentId,
  versionId: VERSION,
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
  versionId: VERSION,
  path: 'notes/a.txt',
  text: body,
  start: 0,
  end: body.length,
});
const version = (versionId: string, fromEdition: number) => ({
  versionId,
  publicationId: OLD,
  fromEdition,
  toEdition: null,
  path: 'notes/a.txt',
  title: 'a.txt',
});
const refusal = (status: number, code: string) =>
  HttpResponse.json({ type: 'about:blank', status, code }, { status });

let owners: (string | null)[];

beforeEach(() => {
  owners = [];
  visit('');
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
    http.get('*/archive/:publication/documents/:document', ({ params }) =>
      HttpResponse.json(
        text(
          documentParam(params.document),
          `body of ${documentParam(params.document)}`,
        ),
      ),
    ),
    http.get('*/archive/:publication/documents/:document/history', () =>
      HttpResponse.json({ versions: [version(VERSION, 1)] }),
    ),
  );
});

function visit(search: string) {
  window.history.replaceState(null, '', `${ARCHIVE}${search}`);
}

function show(initial?: DehydratedState) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 1 } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <ArchiveScreen
        storyId={STORY}
        ownerTag={OWNER_TAG}
        {...(initial && { initial })}
      />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), ...view };
}
const open = (name: string) => screen.findByRole('link', { name });
const query = () => new URL(window.location.href).searchParams;

function documentParam(param: string | readonly string[] | undefined): string {
  if (typeof param !== 'string') {
    throw new Error('expected one document path parameter');
  }
  return param;
}

describe('archive screen', () => {
  it('LW-3 LW-7 keeps a historical selection although a newer head exists', async () => {
    visit(`?publication=${OLD}`);
    show();
    await screen.findByText('Exact edition 1');
    // Once the passage list has loaded, the old checkpoint shows as its passage.
    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: 'Publication' }),
      ).toHaveTextContent('Passage 1 (publication 1)');
    });
    expect(query().get('publication')).toBe(OLD);
    expect(owners).toEqual([OWNER_TAG]);
  });

  it('LW-2 LW-3 resolves latest to a concrete publication and reaches a deleted document earlier', async () => {
    const { user } = show();
    await screen.findByText('Exact edition 2');
    expect(query().get('publication')).toBe(HEAD);
    expect(screen.queryByRole('link', { name: 'deleted.txt' })).toBeNull();
    await user.click(
      await screen.findByRole('combobox', { name: 'Publication' }),
    );
    await user.click(
      await screen.findByRole('option', { name: /publication 1/ }),
    );
    await user.click(await open('deleted.txt'));
    expect(await screen.findByText(`body of ${GONE}`)).toBeInTheDocument();
    expect(query().get('document')).toBe(GONE);
  });

  it('LW-7 a selection read from the address survives a reload', async () => {
    visit(`?publication=${OLD}&document=${KEPT}&version=${VERSION}`);
    show();
    expect(await screen.findByText(`body of ${KEPT}`)).toBeInTheDocument();
    expect(await open('a.txt')).toHaveAttribute('aria-current', 'true');
  });

  it('LW-14 clears the display on a 404', async () => {
    server.use(
      http.get('*/archive/:publication/documents/:document', ({ params }) =>
        params.document === KEPT
          ? HttpResponse.json(text(KEPT, 'secret body'))
          : refusal(404, 'not_available'),
      ),
    );
    visit(`?publication=${OLD}`);
    const { user } = show();
    await user.click(await open('a.txt'));
    await screen.findByText('secret body');
    await user.click(await open('deleted.txt'));
    await screen.findByText(/not available/i);
    expect(screen.queryByText('secret body')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Documents' })).toBeNull();
    expect(
      screen.getByRole('link', { name: /latest publication/i }),
    ).toHaveAttribute('href', ARCHIVE);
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
    visit(`?publication=${OLD}`);
    const { user } = show();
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
    visit(`?publication=${OLD}`);
    show();
    expect(
      screen.getByRole('status', { name: 'Loading the documents' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('status', { name: 'Loading the publications' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/no documents/i)).toBeNull();
    await screen.findByRole('link', { name: 'a.txt' });
    expect(new Set(methods)).toEqual(new Set(['GET']));
    server.events.removeAllListeners();
  });

  it('LW-11 the open document and its history say they are loading', async () => {
    server.use(
      http.get('*/archive/:publication/documents/:document', async () => {
        await delay(50);
        return HttpResponse.json(text(KEPT, 'arrived'));
      }),
      http.get(
        '*/archive/:publication/documents/:document/history',
        async () => {
          await delay(50);
          return HttpResponse.json({ versions: [] });
        },
      ),
    );
    visit(`?publication=${OLD}&document=${KEPT}&version=${VERSION}`);
    show();
    expect(
      await screen.findByRole('status', { name: 'Loading the document' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('status', { name: 'Loading the version history' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('arrived')).toBeInTheDocument();
  });

  it('LW-12 a failed documents read is an alert with a retry', async () => {
    let fail = true;
    server.use(
      http.get('*/api/stories/:story/archive', () =>
        fail
          ? refusal(503, 'unavailable')
          : HttpResponse.json({
              publicationId: OLD,
              edition: 1,
              items: [summary(KEPT, 'notes/a.txt')],
            }),
      ),
    );
    visit(`?publication=${OLD}`);
    const { user } = show();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await open('a.txt')).toBeInTheDocument();
  });

  it('LW-12 a failed publications read is an alert with a retry, and the documents stay usable', async () => {
    let fail = true;
    server.use(
      http.get('*/api/stories/:story/publications', () =>
        fail
          ? refusal(503, 'unavailable')
          : HttpResponse.json({ publications: [passage(OLD, 1)] }),
      ),
    );
    visit(`?publication=${OLD}`);
    const { user } = show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/publications/i);
    await user.click(await open('a.txt'));
    expect(await screen.findByText(`body of ${KEPT}`)).toBeInTheDocument();
    fail = false;
    await user.click(within(alert).getByRole('button', { name: /try again/i }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  it('LW-12 a failed history read is an alert with a retry beside the open document', async () => {
    server.use(
      http.get('*/archive/:publication/documents/:document/history', () =>
        refusal(503, 'unavailable'),
      ),
    );
    visit(`?publication=${OLD}&document=${KEPT}&version=${VERSION}`);
    show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/version history/i);
    expect(
      within(alert).getByRole('button', { name: /try again/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(`body of ${KEPT}`)).toBeInTheDocument();
  });

  it('LW-5 renders by media type, not by file name', async () => {
    server.use(
      http.get('*/api/stories/:story/archive', () =>
        HttpResponse.json({
          publicationId: OLD,
          edition: 1,
          items: [
            {
              ...summary(KEPT, 'notes/a.txt'),
              mediaType: 'text/markdown; charset=utf-8',
            },
            { ...summary(GONE, 'notes/b.md'), mediaType: 'text/plain' },
          ],
        }),
      ),
      http.get('*/archive/:publication/documents/:document', ({ params }) =>
        HttpResponse.json(text(documentParam(params.document), '# Heading')),
      ),
    );
    visit(`?publication=${OLD}`);
    const { user } = show();
    await user.click(await open('a.txt'));
    expect(
      await screen.findByRole('heading', { name: 'Heading' }),
    ).toBeInTheDocument();
    await user.click(await open('b.md'));
    expect(await screen.findByText('# Heading')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Heading' })).toBeNull();
  });

  it('LW-8 each selection is a history entry that Back returns to', async () => {
    visit(`?publication=${OLD}`);
    const before = {
      length: window.history.length,
      href: window.location.href,
    };
    const { user } = show();
    await user.click(await open('a.txt'));
    expect(window.history.length).toBe(before.length + 1);
    expect(query().get('document')).toBe(KEPT);
    // happy-dom reloads the page on `history.back()`; a browser restores the entry and fires popstate.
    window.history.replaceState(null, '', before.href);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'a.txt' })).not.toHaveAttribute(
        'aria-current',
      );
    });
  });

  it('LW-13 an empty publication says so', async () => {
    server.use(
      http.get('*/api/stories/:story/archive', () =>
        HttpResponse.json({ publicationId: OLD, edition: 1, items: [] }),
      ),
    );
    visit(`?publication=${OLD}`);
    show();
    expect(await screen.findByText(/no documents/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /story/i })).toBeInTheDocument();
  });

  it('LW-13 a document with no earlier versions says so', async () => {
    visit(`?publication=${OLD}&document=${KEPT}&version=${VERSION}`);
    show();
    expect(await screen.findByText(/no earlier versions/i)).toBeInTheDocument();
  });

  it('LW-14 an invalid address is not available, with no retry', async () => {
    server.use(
      http.get('*/api/stories/:story/archive', () =>
        refusal(400, 'invalid_request'),
      ),
    );
    visit('?publication=not-an-id');
    show();
    expect(await screen.findByText(/not available/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /try again|retry/i }),
    ).toBeNull();
    expect(
      screen.getByRole('link', { name: /latest publication/i }),
    ).toHaveAttribute('href', ARCHIVE);
  });

  it('LW-14 an address naming a document without a publication is not available', () => {
    visit(`?document=${KEPT}`);
    show();
    expect(screen.getByText(/not available/i)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /latest publication/i }),
    ).toBeInTheDocument();
  });

  it('LW-2 LW-10 the server names the latest publication before the page renders', async () => {
    const first = await loadArchive({
      apiOrigin: window.location.origin,
      cookie: 'session=1',
      ownerTag: OWNER_TAG,
      storyId: STORY,
      searchParams: {},
    });
    expect(first).toEqual({
      kind: 'redirect',
      href: `${ARCHIVE}?publication=${HEAD}`,
    });
  });

  it('LW-2 LW-12 when the server cannot name the latest publication, the page renders and the browser retries', async () => {
    server.use(
      http.get('*/api/stories/:story/archive', () =>
        refusal(503, 'unavailable'),
      ),
    );
    const first = await loadArchive({
      apiOrigin: window.location.origin,
      cookie: 'session=1',
      ownerTag: OWNER_TAG,
      storyId: STORY,
      searchParams: {},
    });
    expect(first.kind).not.toBe('redirect');
  });

  it('LW-10 the first view is read on the server and rendered with the page', async () => {
    const first = await loadArchive({
      apiOrigin: window.location.origin,
      cookie: 'session=1',
      ownerTag: OWNER_TAG,
      storyId: STORY,
      searchParams: { publication: OLD, document: KEPT, version: VERSION },
    });
    if (first.kind !== 'render') {
      throw new Error('expected a rendered first view');
    }
    const browserReads: string[] = [];
    server.events.on('request:start', ({ request }) => {
      browserReads.push(request.url);
    });
    visit(`?publication=${OLD}&document=${KEPT}&version=${VERSION}`);
    show(first.initial);
    expect(screen.getByText('Exact edition 1')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'deleted.txt' }),
    ).toBeInTheDocument();
    expect(screen.getByText(`body of ${KEPT}`)).toBeInTheDocument();
    expect(screen.getByText(/no earlier versions/i)).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Publication' }),
    ).toHaveTextContent('Passage 1 (publication 1)');
    await delay(20);
    expect(browserReads).toEqual([]);
    server.events.removeAllListeners();
  });

  it('LW-16 publications, documents and versions are read in pages the reader extends', async () => {
    const asked: string[] = [];
    server.use(
      http.get('*/api/stories/:story/publications', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        asked.push(`publications:${cursor ?? 'first'}`);
        return HttpResponse.json(
          cursor
            ? { publications: [passage(OLD, 1)] }
            : { publications: [passage(HEAD, 2)], nextCursor: 'p2' },
        );
      }),
      http.get('*/api/stories/:story/archive', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        asked.push(`documents:${cursor ?? 'first'}`);
        return HttpResponse.json(
          cursor
            ? {
                publicationId: OLD,
                edition: 1,
                items: [summary(GONE, 'notes/deleted.txt')],
              }
            : {
                publicationId: OLD,
                edition: 1,
                items: [summary(KEPT, 'notes/a.txt')],
                nextCursor: 'd2',
              },
        );
      }),
      http.get(
        '*/archive/:publication/documents/:document/history',
        ({ request }) => {
          const cursor = new URL(request.url).searchParams.get('cursor');
          asked.push(`versions:${cursor ?? 'first'}`);
          return HttpResponse.json(
            cursor
              ? { versions: [version(EARLIER, 1)] }
              : { versions: [version(VERSION, 2)], nextCursor: 2 },
          );
        },
      ),
    );
    visit(`?publication=${OLD}&document=${KEPT}&version=${VERSION}`);
    const { user } = show();
    await open('a.txt');
    await screen.findByRole('link', { name: /edition 2/i });
    await screen.findByRole('button', { name: /older publications/i });
    expect([...asked].sort()).toEqual([
      'documents:first',
      'publications:first',
      'versions:first',
    ]);
    expect(screen.queryByRole('link', { name: 'deleted.txt' })).toBeNull();

    await user.click(screen.getByRole('button', { name: /more documents/i }));
    expect(await open('deleted.txt')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /older versions/i }));
    expect(
      await screen.findByRole('link', { name: /edition 1/i }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: /older publications/i }),
    );
    await waitFor(() => {
      expect(asked).toContain('publications:p2');
    });
    expect(asked).toContain('documents:d2');
    expect(asked).toContain('versions:2');
  });

  it('LW-17 one heading outline, the current document and version marked, loading announced politely', async () => {
    server.use(
      http.get('*/archive/:publication/documents/:document', () =>
        HttpResponse.json(text(KEPT, '# Inside')),
      ),
      http.get('*/api/stories/:story/archive', () =>
        HttpResponse.json({
          publicationId: OLD,
          edition: 1,
          items: [
            { ...summary(KEPT, 'notes/a.txt'), mediaType: 'text/markdown' },
          ],
        }),
      ),
      http.get('*/archive/:publication/documents/:document/history', () =>
        HttpResponse.json({
          versions: [version(VERSION, 2), version(EARLIER, 1)],
        }),
      ),
    );
    visit(`?publication=${OLD}&document=${KEPT}&version=${VERSION}`);
    show();
    const loading = screen.getAllByRole('status');
    expect(loading.length).toBeGreaterThan(0);
    for (const region of loading) {
      expect(region).not.toHaveAttribute('aria-live', 'assertive');
    }
    await screen.findByRole('heading', { name: 'Inside' });
    await screen.findByRole('link', { name: /edition 1/i });

    const headings = screen
      .getAllByRole('heading')
      .map((heading) => Number(heading.tagName.slice(1)));
    expect(headings.filter((level) => level === 1)).toHaveLength(1);
    expect(headings[0]).toBe(1);
    for (const [index, level] of headings.entries()) {
      expect(level - (headings[index - 1] ?? 0)).toBeLessThanOrEqual(1);
    }
    expect(await open('a.txt')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: /edition 2/i })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(
      screen.getByRole('link', { name: /edition 1/i }),
    ).not.toHaveAttribute('aria-current');
  });

  it('LW-12 a failed open-document read is an alert with a retry', async () => {
    let fail = true;
    server.use(
      http.get('*/archive/:publication/documents/:document', ({ params }) =>
        fail
          ? refusal(503, 'unavailable')
          : HttpResponse.json(
              text(documentParam(params.document), 'recovered body'),
            ),
      ),
    );
    visit(`?publication=${OLD}&document=${KEPT}&version=${VERSION}`);
    const { user } = show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/document could not be read/i);
    fail = false;
    await user.click(within(alert).getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('recovered body')).toBeInTheDocument();
  });

  it('LW-12 a failed latest-publication read is an alert with a retry', async () => {
    let fail = true;
    server.use(
      http.get('*/api/stories/:story/archive', () =>
        fail
          ? refusal(503, 'unavailable')
          : HttpResponse.json({
              publicationId: HEAD,
              edition: 2,
              items: [summary(KEPT, 'notes/a.txt')],
            }),
      ),
    );
    const { user } = show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/latest publication could not be read/i);
    fail = false;
    await user.click(within(alert).getByRole('button', { name: /try again/i }));
    await waitFor(() => {
      expect(query().get('publication')).toBe(HEAD);
    });
  });

  it('LW-14 a latest-publication read that answers not found is not available, without offering the latest', async () => {
    server.use(
      http.get('*/api/stories/:story/archive', () => refusal(404, 'not_found')),
    );
    show();
    expect(await screen.findByText(/not available/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /latest publication/i }),
    ).toBeNull();
  });

  it.each([
    ['a document without a version', `?publication=${OLD}&document=${KEPT}`],
    [
      'a start that is not a number',
      `?publication=${OLD}&document=${KEPT}&version=${VERSION}&start=abc`,
    ],
    ['a version without a document', `?publication=${OLD}&version=${VERSION}`],
  ])('LW-14 an address naming %s is not available', (_name, search) => {
    visit(search);
    show();
    expect(screen.getByText(/not available/i)).toBeInTheDocument();
  });

  it('LW-7 a part start in the address is kept in the links that move through the document', async () => {
    server.use(
      http.get('*/archive/:publication/documents/:document', ({ params }) =>
        HttpResponse.json({
          ...text(documentParam(params.document), 'the second part'),
          start: 4,
          end: 19,
        }),
      ),
    );
    visit(`?publication=${OLD}&document=${KEPT}&version=${VERSION}&start=4`);
    show();
    expect(await screen.findByText('the second part')).toBeInTheDocument();
    expect(query().get('start')).toBe('4');
  });

  it('LW-16 a failed next page of versions is an alert with a retry', async () => {
    let failNext = true;
    server.use(
      http.get(
        '*/archive/:publication/documents/:document/history',
        ({ request }) => {
          if (!new URL(request.url).searchParams.get('cursor')) {
            return HttpResponse.json({
              versions: [version(VERSION, 2)],
              nextCursor: 2,
            });
          }
          return failNext
            ? refusal(503, 'unavailable')
            : HttpResponse.json({ versions: [version(EARLIER, 1)] });
        },
      ),
    );
    visit(`?publication=${OLD}&document=${KEPT}&version=${VERSION}`);
    const { user } = show();
    await user.click(
      await screen.findByRole('button', { name: /older versions/i }),
    );
    const alert = await screen.findByRole('alert');
    failNext = false;
    await user.click(within(alert).getByRole('button', { name: /try again/i }));
    expect(
      await screen.findByRole('link', { name: /edition 1/i }),
    ).toBeInTheDocument();
  });

  it.todo('LW-6 a spoiler-sensitive version stays hidden until revealed');
  it.todo(
    'LW-17 fully operable by keyboard at a 320 CSS pixel wide viewport (browser suite)',
  );
});
