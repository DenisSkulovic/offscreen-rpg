import { http, HttpResponse } from 'msw';
import { server } from '../server';

export const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
export const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const STORY = id(1);
export const KEPT = id(21);
export const GONE = id(22);
export const V1 = id(31);
export const V2 = id(32);
export const ARCHIVE = `/stories/${STORY}/archive`;

export const entry = (documentId: string, path: string, versionId = V2) => ({
  documentId,
  versionId,
  path,
  atHand: false,
});
export const summary = (number: number) => ({
  number,
  preview: `passage ${String(number)}`,
  options: [],
  publishedAt: '2026-12-19T00:00:00.000Z',
});

// The API's error body (API-41, API-42) always carries its request id.
export const refusal = (status: number, code: string) =>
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

/**
 * The API of one story: passages 2 and 1, one document kept, one deleted after passage 1, and two
 * versions of each document.
 */
export function serveArchive() {
  server.use(
    http.get('*/api/stories/:story/passages', () =>
      HttpResponse.json({ items: [summary(2), summary(1)] }),
    ),
    http.get('*/api/stories/:story/passages/:number/library', ({ params }) =>
      params.number === '0'
        ? refusal(404, 'not_found')
        : HttpResponse.json({
            items: [
              entry(KEPT, 'notes/a.txt'),
              ...(params.number === '1'
                ? [entry(GONE, 'notes/deleted.txt', V1)]
                : []),
            ],
          }),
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
}

/** The story has a setup of one document, and `passages` after it, newest first. */
export function serveSetup(passages: number[] = [], path = 'world/tides.md') {
  const setup = { path };
  server.use(
    http.get('*/api/stories/:story/passages', () =>
      HttpResponse.json({ items: passages.map(summary) }),
    ),
    http.get('*/api/stories/:story/passages/0/library', () =>
      HttpResponse.json({ items: [entry(KEPT, setup.path)] }),
    ),
  );
  return setup;
}

/** Records the address of every request, as path and query. */
export function recordRequests() {
  const sent: string[] = [];
  server.events.on('request:start', ({ request }) => {
    const { pathname, search } = new URL(request.url);
    sent.push(`${pathname}${search}`);
  });
  return sent;
}

/** A promise a case releases itself, to order answers. */
export function gate() {
  let release: (() => void) | undefined;
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { open: () => release?.(), opened };
}
