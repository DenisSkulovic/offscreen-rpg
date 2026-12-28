import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { DOCUMENT_LIMITS } from '@offscreen/document-collections/schemas';
import { ApiError } from '@offscreen/web-http';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  KEPT,
  OWNER_TAG,
  recordRequests,
  refusal,
  serveArchive,
  STORY,
  V1,
} from '../test/fixtures/archive';
import { server } from '../test/server';
import {
  browserArchive,
  documentOptions,
  documentsOptions,
  historyOptions,
  latestPassageOptions,
  passagesOptions,
} from './queries';

const archive = browserArchive(STORY, OWNER_TAG);
const base = `/api/stories/${STORY}/passages`;

beforeEach(serveArchive);

describe('archive reads', () => {
  it('LW-1 LW-3 LW-4 asks for each read at its own address', async () => {
    const sent = recordRequests();
    const reads = scopedQueryClient();
    await reads.query(latestPassageOptions(archive));
    await reads.infiniteQuery(passagesOptions(archive));
    await reads.infiniteQuery(documentsOptions(archive, 1));
    await reads.query(
      documentOptions(archive, 1, { documentId: KEPT, versionId: V1 }),
    );
    await reads.query(historyOptions(archive, 1, KEPT));
    expect(sent).toEqual([
      base,
      base,
      `${base}/1/library`,
      `${base}/1/library/${KEPT}?versionId=${V1}`,
      `${base}/1/library/${KEPT}/history`,
    ]);
  });

  it('LW-37 DC-84 opens the largest document that may be written, in the characters that take most room on the way', async () => {
    const limits: { readonly pathUnits: number; readonly bodyBytes?: number } =
      DOCUMENT_LIMITS;
    // JSON writes each of these bytes as six; a path holds no control character, so quotes.
    const largest = {
      documentId: KEPT,
      versionId: V1,
      path: '"'.repeat(limits.pathUnits),
      text: '\u0001'.repeat(limits.bodyBytes ?? 0),
      content: 'present',
    };
    server.use(
      http.get(`*${base}/1/library/${KEPT}`, () => HttpResponse.json(largest)),
    );

    const opened = await scopedQueryClient().query(
      documentOptions(archive, 1, { documentId: KEPT, versionId: V1 }),
    );

    expect(opened.text.length).toBe(limits.bodyBytes);
    expect(opened).toEqual(largest);
  });

  it('LW-20 sends the owner scope with every read', async () => {
    const owners: (string | null)[] = [];
    server.events.on('request:start', ({ request }) => {
      owners.push(request.headers.get('X-Offscreen-Owner'));
    });
    const reads = scopedQueryClient();
    await reads.infiniteQuery(passagesOptions(archive));
    await reads.infiniteQuery(documentsOptions(archive, 2));
    await reads.query(historyOptions(archive, 2, KEPT));
    expect(owners).toEqual([OWNER_TAG, OWNER_TAG, OWNER_TAG]);
  });

  it('LW-16 reads the next page from the cursor the last one gave', async () => {
    server.use(
      http.get('*/passages/:number/library', ({ request }) =>
        HttpResponse.json(
          new URL(request.url).searchParams.has('cursor')
            ? { items: [] }
            : { items: [], next: 'notes/a b.txt' },
        ),
      ),
    );
    const sent = recordRequests();
    await scopedQueryClient().infiniteQuery({
      ...documentsOptions(archive, 2),
      pages: 2,
    });
    expect(sent).toEqual([
      `${base}/2/library`,
      `${base}/2/library?cursor=notes%2Fa+b.txt`,
    ]);
  });

  it('LW-20 keys every read by the account, its kind and the story, each apart from the others', () => {
    const keys = [
      latestPassageOptions(archive),
      passagesOptions(archive),
      documentsOptions(archive, 2),
      historyOptions(archive, 2, KEPT),
      documentOptions(archive, 2, { documentId: KEPT, versionId: V1 }),
    ].map((options) => options.queryKey);
    expect(keys.map((key) => key.slice(0, 4))).toEqual(
      ['latest', 'passages', 'documents', 'history', 'document'].map((kind) => [
        'library',
        OWNER_TAG,
        kind,
        STORY,
      ]),
    );
  });

  describe('LW-12 an unavailable read is sent again once before the failure shows', () => {
    async function sentFor(answer: () => Response) {
      server.use(http.get('*/passages/:number/library', answer));
      const sent = recordRequests();
      await expect(
        scopedQueryClient().infiniteQuery(documentsOptions(archive, 2)),
      ).rejects.toBeInstanceOf(ApiError);
      return sent.length;
    }

    it.each([
      { status: 503, code: 'unavailable', reads: 2 },
      { status: 429, code: 'rate_limited', reads: 1 },
    ])(
      'a read answered $status is sent $reads time(s)',
      async ({ status, code, reads }) => {
        expect(await sentFor(() => refusal(status, code))).toBe(reads);
      },
    );

    it('a lost connection is sent twice', async () => {
      expect(await sentFor(() => HttpResponse.error())).toBe(2);
    });

    it('a server error without the API error body is sent once', async () => {
      expect(
        await sentFor(() => new HttpResponse('oops', { status: 502 })),
      ).toBe(1);
    });
  });
});
