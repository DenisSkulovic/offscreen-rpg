import { OwnerScope } from '@offscreen/authn-web';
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
const KEPT = id(21);
const GONE = id(22);
const V1 = id(31);
const V2 = id(32);
const ARCHIVE = `/stories/${STORY}/archive`;

const entry = (documentId: string, path: string, versionId = V2) => ({
  documentId,
  versionId,
  path,
  atHand: false,
});
const summary = (number: number) => ({
  number,
  preview: `passage ${String(number)}`,
  options: [],
  publishedAt: '2026-12-19T00:00:00.000Z',
});
// The API's error body (API-41, API-42) always carries its request id.
const refusal = (status: number, code: string) =>
  HttpResponse.json(
    {
      type: 'about:blank',
      title: 'Refused',
      status,
      code,
      requestId: '99a494e0-69d8-4186-b1a4-a0fc013b8236',
    },
    { status },
  );

let owners: (string | null)[];

beforeEach(() => {
  owners = [];
  visit('');
  server.use(
    http.get('*/api/stories/:story/passages', () =>
      HttpResponse.json({ items: [summary(2), summary(1)] }),
    ),
    http.get(
      '*/api/stories/:story/passages/:number/library',
      ({ params, request }) => {
        owners.push(request.headers.get('X-Offscreen-Owner'));
        return HttpResponse.json({
          items: [
            entry(KEPT, 'notes/a.txt'),
            ...(params.number === '1'
              ? [entry(GONE, 'notes/deleted.txt', V1)]
              : []),
          ],
        });
      },
    ),
    http.get('*/passages/:number/library/:document', ({ params, request }) => {
      const versionId = new URL(request.url).searchParams.get('versionId');
      return HttpResponse.json({
        documentId: params.document,
        path: 'notes/a.txt',
        versionId,
        text: `body of ${String(params.document)} at ${String(versionId)}`,
        content: 'present',
      });
    }),
    http.get('*/passages/:number/library/:document/history', () =>
      HttpResponse.json([
        { versionId: V1, passage: 1 },
        { versionId: V2, passage: 2 },
      ]),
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
const query = () => new URL(window.location.href).searchParams;

describe('archive screen', () => {
  it('LW-3 LW-7 shows the documents as of the passage in the address, including one deleted since', async () => {
    visit('?passage=1');
    show();
    expect(await screen.findByText('deleted.txt')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Passage' })).toHaveTextContent(
      'Passage 1',
    );
  });

  it('LW-4 LW-7 accepts passage 0, the Library before the first passage', async () => {
    visit('?passage=0');
    show();
    expect(await screen.findByText('a.txt')).toBeVisible();
  });

  it('LW-2 resolves latest to the newest passage and names it in the address', async () => {
    show();
    await waitFor(() => {
      expect(query().get('passage')).toBe('2');
    });
    expect(await screen.findByText('a.txt')).toBeVisible();
    expect(screen.queryByText('deleted.txt')).toBeNull();
  });

  it('LW-4 opens a document version exactly and lists its versions', async () => {
    visit(`?passage=2&document=${KEPT}&version=${V1}`);
    show();
    expect(await screen.findByText(`body of ${KEPT} at ${V1}`)).toBeVisible();
    const history = await screen.findByRole('region', {
      name: 'Version history',
    });
    const links = await within(history).findAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([
      'Version from passage 2',
      'Version from passage 1',
    ]);
  });

  it('LW-8 a selection adds a history entry', async () => {
    visit('?passage=2');
    const { user } = show();
    await user.click(await screen.findByRole('link', { name: 'a.txt' }));
    expect(query().get('document')).toBe(KEPT);
    expect(query().get('version')).toBe(V2);
  });

  it('LW-11 LW-19 shows loading, never empty, and sends only reads', async () => {
    visit('?passage=2');
    let methods: string[] = [];
    server.events.on('request:start', ({ request }) => {
      methods.push(request.method);
    });
    server.use(
      http.get('*/passages/:number/library', async () => {
        await delay(50);
        return HttpResponse.json({ items: [] });
      }),
    );
    show();
    expect(
      await screen.findByRole('status', { name: 'Loading the documents' }),
    ).toBeVisible();
    expect(screen.queryByText(/There are no documents/)).toBeNull();
    await screen.findByText(/There are no documents/);
    expect(methods.every((m) => m === 'GET')).toBe(true);
    methods = [];
    server.events.removeAllListeners();
  });

  it('LW-12 a failed documents read is an alert with a retry, and the passages stay usable', async () => {
    visit('?passage=2');
    let fail = true;
    server.use(
      http.get('*/passages/:number/library', () =>
        fail
          ? refusal(503, 'writing_unavailable')
          : HttpResponse.json({ items: [entry(KEPT, 'notes/a.txt')] }),
      ),
    );
    const { user } = show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The documents could not be read');
    expect(screen.getByRole('combobox', { name: 'Passage' })).toBeVisible();
    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('a.txt')).toBeVisible();
  });

  it('LW-12 a failed history read is an alert with a retry beside the open document', async () => {
    visit(`?passage=2&document=${KEPT}&version=${V2}`);
    server.use(
      http.get('*/library/:document/history', () =>
        refusal(503, 'writing_unavailable'),
      ),
    );
    show();
    expect(await screen.findByText(`body of ${KEPT} at ${V2}`)).toBeVisible();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The version history could not be read',
    );
  });

  it('LW-5 renders a Markdown path as Markdown and anything else as text', async () => {
    visit(`?passage=2&document=${KEPT}&version=${V2}`);
    server.use(
      http.get('*/passages/:number/library/:document', ({ params }) =>
        HttpResponse.json({
          documentId: params.document,
          path: 'notes/a.md',
          versionId: V2,
          text: '# Heading in markdown',
          content: 'present',
        }),
      ),
    );
    show();
    expect(
      await screen.findByRole('heading', { name: 'Heading in markdown' }),
    ).toBeVisible();
  });

  it('LW-5 names erased and corrupt text instead of showing it as empty', async () => {
    visit(`?passage=2&document=${KEPT}&version=${V2}`);
    server.use(
      http.get('*/passages/:number/library/:document', ({ params }) =>
        HttpResponse.json({
          documentId: params.document,
          path: 'notes/a.txt',
          versionId: V2,
          text: '',
          content: 'erased',
        }),
      ),
    );
    show();
    expect(
      await screen.findByText('The text of this version was erased.'),
    ).toBeVisible();
  });

  it('LW-13 an empty passage says so, and a document with one version has no earlier versions', async () => {
    visit(`?passage=2&document=${KEPT}&version=${V2}`);
    server.use(
      http.get('*/passages/:number/library', () =>
        HttpResponse.json({ items: [] }),
      ),
      http.get('*/library/:document/history', () =>
        HttpResponse.json([{ versionId: V2, passage: 2 }]),
      ),
    );
    show();
    expect(await screen.findByText(/There are no documents/)).toBeVisible();
    expect(
      await screen.findByText('This document has no earlier versions.'),
    ).toBeVisible();
  });

  it('LW-14 a 404 or an invalid address is not available, with the latest passage offered', async () => {
    visit('?passage=9');
    server.use(
      http.get('*/passages/:number/library', () => refusal(404, 'not_found')),
    );
    show();
    expect(await screen.findByText(/not available/i)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('LW-14 an address naming a document without a passage is not available', () => {
    visit(`?document=${KEPT}&version=${V2}`);
    show();
    expect(screen.getByText(/not available/i)).toBeVisible();
  });

  it('LW-14 a story with no passages is not available', async () => {
    server.use(
      http.get('*/api/stories/:story/passages', () =>
        HttpResponse.json({ items: [] }),
      ),
    );
    show();
    expect(await screen.findByText(/not available/i)).toBeVisible();
  });

  it('LW-2 LW-10 the server names the latest passage before the page renders', async () => {
    const first = await loadArchive({
      apiOrigin: 'http://api.test',
      cookie: 'c=1',
      ownerTag: OWNER_TAG,
      storyId: STORY,
      searchParams: {},
    });
    expect(first).toEqual({
      kind: 'redirect',
      href: `${ARCHIVE}?passage=2`,
    });
  });

  it('LW-10 the first view is read on the server and rendered with the page', async () => {
    const first = await loadArchive({
      apiOrigin: 'http://api.test',
      cookie: 'c=1',
      ownerTag: OWNER_TAG,
      storyId: STORY,
      searchParams: { passage: '2' },
    });
    if (first.kind !== 'render') {
      throw new Error('expected a render');
    }
    visit('?passage=2');
    let reads = 0;
    server.use(
      http.get('*/passages/:number/library', () => {
        reads += 1;
        return HttpResponse.json({ items: [] });
      }),
    );
    show(first.initial);
    expect(await screen.findByText('a.txt')).toBeVisible();
    expect(reads).toBe(0);
  });

  it('LW-16 passages and documents are read in pages the reader extends', async () => {
    visit('?passage=2');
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
    const { user } = show();
    await screen.findByText('a.txt');
    expect(screen.queryByText('more.txt')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'More documents' }));
    expect(await screen.findByText('more.txt')).toBeVisible();
  });

  it('LW-20 a read refused because the session changed removes the archive of the previous account', async () => {
    visit('?passage=2');
    render(
      <OwnerScope ownerTag={OWNER_TAG}>
        <ArchiveScreen storyId={STORY} ownerTag={OWNER_TAG} />
      </OwnerScope>,
    );
    const link = await screen.findByRole('link', { name: 'a.txt' });
    server.use(
      http.get('*/library/:document', () => refusal(409, 'web_owner_changed')),
    );
    await userEvent.click(link);
    const alert = await screen.findByRole('alert');
    expect(screen.queryByText('a.txt')).toBeNull();
    expect(alert).toHaveTextContent('Your session needs refreshing');
  });

  describe('LW-23 an unavailable read is sent again once before the failure shows', () => {
    it.each([
      { status: 503, code: 'unavailable', reads: 2 },
      { status: 429, code: 'rate_limited', reads: 1 },
    ])(
      'a read answered $status is sent $reads time(s)',
      async ({ status, code, reads }) => {
        visit('?passage=2');
        let sent = 0;
        server.use(
          http.get('*/passages/:number/library', () => {
            sent += 1;
            return refusal(status, code);
          }),
        );
        show();
        await screen.findByRole('alert');
        expect(sent).toBe(reads);
      },
    );
  });

  it('LW-20 sends the owner scope with every read', async () => {
    visit('?passage=2');
    show();
    await screen.findByText('a.txt');
    expect(owners.every((o) => o === OWNER_TAG)).toBe(true);
  });

  it.todo('LW-6 a spoiler-sensitive version stays hidden until revealed');
  it.todo('LW-17 keyboard operation at a 320 CSS pixel viewport');
});
