import {
  collectionDocumentPageSchema,
  collectionDocumentSchema,
  documentRangeQuerySchema,
  documentsQuerySchema,
} from '@offscreen/document-collections/schemas';
import type { StorySummary } from '@offscreen/story-play/schemas';
import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import type { z } from 'zod';
import { server } from '../server';

export const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
export const ACCOUNT_TAG = `v1.account.${'c'.repeat(64)}`;
export const OTHER_ACCOUNT_TAG = `v1.account.${'d'.repeat(64)}`;
export const RECORD_KEY = `offscreen.start.${ACCOUNT_TAG}`;
export const TYPED_KEY = 'offscreen.typed';
export const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const story = (
  n: number,
  title = `Story ${String(n)}`,
  state: StorySummary['state'] = 'playable',
) => ({
  storyId: id(n),
  title,
  state,
  profileName: 'Storyteller',
});

/** The record the tab writes before it sends a start. */
export const startRecord = (clientKey: string, prompt = 'Fish') => ({
  clientKey,
  mode: 'live' as const,
  prompt,
});

export const storedRecord = () => window.sessionStorage.getItem(RECORD_KEY);

/** Records the address of every request, as path and query. */
export function recordRequests() {
  const sent: string[] = [];
  server.events.on('request:start', ({ request }) => {
    const { pathname, search } = new URL(request.url);
    sent.push(`${pathname}${search}`);
  });
  return sent;
}

/** A command the API accepted: it answers `202`, and never `200` (API-32). */
export const accepted = (
  body: object = { state: 'playable', storyId: id(3) },
) => HttpResponse.json(body, { status: 202 });

/** A refusal's problem document with its status. */
export const refusal = (status: number, code: string, more = {}) =>
  HttpResponse.json(
    { type: 'about:blank', title: 'Refused', status, code, ...more },
    { status },
  );

/** A starter as `GET /api/starters` lists it. */
export const starter = (
  key: string,
  title: string,
  prompt: string,
  brings: { storyteller?: string; hasSetup?: boolean } = {},
) => ({
  key,
  title,
  summary: `About ${title}`,
  prompt,
  hasSetup: false,
  ...brings,
});

export const starters = () => [
  starter('fish', 'Fish', 'The fish strike.'),
  starter('light', 'Lighthouse', 'A keeper waits.'),
];

export const profile = (n: number, name: string) => ({
  profileId: id(n),
  headRevisionId: id(n + 50),
  headRevision: 1,
  kind: 'builtin' as const,
  builtinKey: null,
  name,
  description: `How ${name} writes`,
  instructions: `${name} instructions`,
  presentation: {},
});

/** Two Storytellers, the default being the one numbered `fallback`. */
export const catalogue = (fallback: number | null = 2) => ({
  default:
    fallback === null
      ? null
      : { profileId: id(fallback), revisionId: id(fallback + 50) },
  items: [profile(1, 'Novelist'), profile(2, 'Observer')],
});

export const profilesAnswer = (body: object) =>
  http.get('*/api/storyteller/profiles', () => HttpResponse.json(body));

export const collection = (n: number) => ({
  collectionId: id(n),
  edition: 1,
  title: `Lore ${String(n)}`,
});

/** Five collections of the participant's own, and one shared with them. */
export const collectionsAnswer = http.get('*/api/collections', ({ request }) =>
  HttpResponse.json({
    items:
      new URL(request.url).searchParams.get('scope') === 'shared'
        ? [collection(21)]
        : [11, 12, 13, 14, 15].map(collection),
  }),
);

/** Offered or not, or the money refusal of an offered mode. */
type Offer =
  boolean | 'allowance_used_up' | 'writing_paused' | 'writing_unavailable';

/** The start offer of each mode: that it is offered, or the refusal of a mode that is not. */
export const offers = (live: Offer, scripted: Offer) =>
  http.get('*/api/stories/start-offer', ({ request }) => {
    const mode = new URL(request.url).searchParams.get('mode');
    const offer = mode === 'scripted' ? scripted : live;
    if (typeof offer === 'string') {
      return refusal(offer === 'allowance_used_up' ? 402 : 503, offer);
    }
    return offer ? HttpResponse.json({}) : refusal(422, 'mode_unavailable');
  });

/** What a component is given of a read: its answer, or that it failed, and the way to read again. */
export const catalogueRead = <T>(data: T | undefined, isError = false) => ({
  data,
  isError,
  error: null,
  isFetching: false,
  refetch: vi.fn(() => Promise.resolve()),
});

export const documentSummary = (
  n: number,
  title = `Page ${String(n)}`,
  mediaType = 'text/markdown',
) => ({
  documentId: id(n),
  versionId: id(n + 500),
  path: `lore/${String(n)}.md`,
  title,
  mediaType,
  labels: [],
  utf8Bytes: 10,
});

/** An answer of a preview route, refused as the API refuses a query it does not take. */
const previewRead = (
  path: string,
  query: z.ZodType,
  answer: z.ZodType<Record<string, unknown>>,
  respond: (request: Request) => object | Promise<object>,
) =>
  http.get(path, async ({ request }) => {
    const given = Object.fromEntries(new URL(request.url).searchParams);
    if (!query.safeParse(given).success) {
      return refusal(400, 'invalid_request');
    }
    const body = await respond(request);
    return body instanceof Response
      ? body
      : HttpResponse.json(answer.parse(body));
  });

/** The documents of one edition; each call of `pages` answers one page, the first without a cursor. */
export const documentListAnswer = (
  respond: (cursor: string | null) => object | Response,
) =>
  previewRead(
    '*/api/collections/:collectionId/editions/:edition/documents',
    documentsQuerySchema,
    collectionDocumentPageSchema,
    (request) => respond(new URL(request.url).searchParams.get('cursor')),
  );

export const documentPage = (items: object[], nextCursor?: string) => ({
  collectionId: id(11),
  edition: 1,
  items,
  ...(nextCursor !== undefined && { nextCursor }),
});

/** A range of one document: `start` is where the reader asked to go on. */
export const documentAnswer = (
  respond: (start: number) => object | Promise<object>,
) =>
  previewRead(
    '*/api/collections/:collectionId/editions/:edition/documents/:documentId',
    documentRangeQuerySchema,
    collectionDocumentSchema,
    (request) =>
      respond(Number(new URL(request.url).searchParams.get('start') ?? 0)),
  );

export const documentRange = (text: string, start = 0, nextStart?: number) => ({
  collectionId: id(11),
  edition: 1,
  documentId: id(1),
  versionId: id(501),
  path: 'lore/1.md',
  text,
  start,
  end: start + text.length,
  ...(nextStart !== undefined && { nextStart }),
});
