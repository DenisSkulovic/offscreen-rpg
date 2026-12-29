// @vitest-environment node
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ARCHIVE,
  KEPT,
  OWNER_TAG,
  recordRequests,
  refusal,
  serveArchive,
  serveSetup,
  STORY,
  V1,
} from '../../test/fixtures/archive';
import { server } from '../../test/server';
import { loadArchive, type LoadArchiveInput } from './archive-loader';

vi.mock('server-only', () => ({}));

const load = (searchParams: LoadArchiveInput['searchParams']) =>
  loadArchive({
    apiOrigin: 'http://api.test',
    cookie: 'c=1',
    ownerTag: OWNER_TAG,
    storyId: STORY,
    searchParams,
  });

async function statesOf(searchParams: LoadArchiveInput['searchParams']) {
  const first = await load(searchParams);
  if (first.kind !== 'render') {
    throw new Error('expected a render');
  }
  return first.state.queries.map((query) => query.state.status);
}

const base = `/api/stories/${STORY}/passages`;

beforeEach(serveArchive);

describe('the first view on the server', () => {
  it('LW-2 LW-10 the server names the latest passage before the page renders', async () => {
    await expect(load({})).resolves.toEqual({
      kind: 'redirect',
      href: `${ARCHIVE}?passage=2`,
    });
  });

  it('LW-41 the server names the setup where there is no passage yet', async () => {
    serveSetup();
    await expect(load({})).resolves.toEqual({
      kind: 'redirect',
      href: `${ARCHIVE}?passage=0`,
    });
  });

  it('LW-10 reads what the address names, with the session of the reader', async () => {
    const headers: (string | null)[][] = [];
    server.events.on('request:start', ({ request }) => {
      headers.push([
        request.headers.get('cookie'),
        request.headers.get('X-Offscreen-Owner'),
      ]);
    });
    const sent = recordRequests();
    const statuses = await statesOf({
      passage: '2',
      document: KEPT,
      version: V1,
    });
    expect(statuses).toEqual(Array.from({ length: 5 }, () => 'success'));
    expect(sent.toSorted()).toEqual([
      base,
      `${base}/0/library`,
      `${base}/2/library`,
      `${base}/2/library/${KEPT}/history`,
      `${base}/2/library/${KEPT}?versionId=${V1}`,
    ]);
    expect(headers).toEqual(
      Array.from({ length: 5 }, () => ['c=1', OWNER_TAG]),
    );
  });

  it('LW-10 leaves a failed read to the browser after one attempt', async () => {
    server.use(
      http.get('*/passages/:number/library', () => refusal(503, 'unavailable')),
    );
    const sent = recordRequests();
    expect(await statesOf({ passage: '2' })).toEqual(['success']);
    // The passages, the documents and whether there is a setup.
    expect(sent).toHaveLength(3);
  });

  it.each([
    ['the passages cannot be read', () => refusal(503, 'unavailable')],
    ['there is no passage', () => HttpResponse.json({ items: [] })],
  ])('LW-2 renders without a redirect when %s', async (_, answer) => {
    server.use(http.get('*/api/stories/:story/passages', answer));
    await expect(load({})).resolves.toMatchObject({ kind: 'render' });
  });

  it('LW-14 takes the first of a repeated parameter, as the browser does', async () => {
    const sent = recordRequests();
    await statesOf({ passage: ['1', '2'] });
    expect(sent).toContain(`${base}/1/library`);
  });

  it('LW-14 reads nothing for an address that is not valid', async () => {
    const sent = recordRequests();
    expect(await statesOf({ passage: ['x', '2'] })).toEqual([]);
    expect(sent).toEqual([]);
  });
});
