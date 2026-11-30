import { http, HttpResponse, type HttpResponseResolver, type PathParams } from 'msw';
import { makeDraft, fixtureDraftId } from '@/src/test/draft-fixtures';
import { makeStorySnapshot, fixtureIds } from '@/src/test/story-fixtures';
import { playerTag } from '@/src/test/web-owner-fixture';

const V1 = '/api/web/v1';
const PROTOCOL = 'X-Offscreen-Web-Protocol';
const OWNER = 'X-Offscreen-Owner';

/**
 * The synthetic fixture owner every guarded story/test mounts under (08 fixture,
 * `withIsolatedQueryClient` default). Never a production identity.
 */
export const storyOwnerTag = playerTag();

function marked(response: Response, ownerTag: string | null): Response {
  response.headers.set(PROTOCOL, '1');
  if (ownerTag !== null) response.headers.set(OWNER, ownerTag);
  return response;
}

/**
 * Guarded v1 handler: refuses (marker only, no owner echo) when the request
 * does not carry the expected synthetic owner tag; otherwise marks the
 * resolver's response with the protocol marker and the matching owner tag.
 */
function guarded(
  method: 'get' | 'put',
  path: string,
  resolver: HttpResponseResolver<PathParams, any, any>,
  expectedTag: string = storyOwnerTag,
) {
  return http[method](`${V1}${path}`, async (info) => {
    if (info.request.headers.get(OWNER) !== expectedTag) {
      return marked(
        HttpResponse.json({ code: 'web_owner_changed', error: 'owner mismatch' }, { status: 409 }),
        null,
      );
    }
    const result = await resolver(info);
    if (!(result instanceof Response)) {
      return marked(HttpResponse.json({ error: 'no response' }, { status: 500 }), null);
    }
    // Refusals (non-2xx) carry the marker only; success echoes the owner.
    return marked(result, result.ok ? expectedTag : null);
  });
}

export const guardedGet = (
  path: string,
  resolver: HttpResponseResolver<PathParams, any, any>,
) => guarded('get', path, resolver);
export const guardedPut = (
  path: string,
  resolver: HttpResponseResolver<PathParams, any, any>,
) => guarded('put', path, resolver);

export const emptyStoriesHandlers = [
  guardedGet('/stories', () =>
    HttpResponse.json({ items: [], nextBefore: null }),
  ),
];

/** First-page stories failure (domain 500: a marked 503 would suspend the owner by design) — must not render verified-empty copy. */
export const failedStoriesHandlers = [
  guardedGet('/stories', () =>
    HttpResponse.json({ message: 'unavailable' }, { status: 500 }),
  ),
];

export const oneStoryHandlers = [
  guardedGet('/stories', () =>
    HttpResponse.json({
      items: [
        {
          id: fixtureIds.storyId,
          title: 'Ashfall Approach',
          status: 'live',
          storyteller: null,
        },
      ],
      nextBefore: null,
    }),
  ),
];

export const pagedStoriesHandlers = [
  guardedGet('/stories', ({ request }) => {
    const before = new URL(request.url).searchParams.get('before');
    if (before) {
      return HttpResponse.json({
        items: [
          {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            title: 'Older silt road',
            status: 'live',
            storyteller: null,
          },
        ],
        nextBefore: null,
      });
    }
    return HttpResponse.json({
      items: [
        {
          id: fixtureIds.storyId,
          title: 'Ashfall Approach',
          status: 'live',
          storyteller: null,
        },
      ],
      nextBefore: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    });
  }),
];

export const emptyDraftsHandlers = [
  guardedGet('/drafts', () =>
    HttpResponse.json({ items: [], nextCursor: null }),
  ),
];

export const draftConflictHandlers = [
  guardedGet(`/drafts/${fixtureDraftId}`, () =>
    HttpResponse.json(makeDraft()),
  ),
  guardedPut(`/drafts/${fixtureDraftId}`, () =>
    HttpResponse.json(
      { error: 'Revision conflict', code: 'conflict' },
      { status: 409 },
    ),
  ),
];

export const emptyPresetHandlers = [
  guardedGet('/stories/presets/catalogue', () => HttpResponse.json([])),
  guardedGet('/stories/presets', () => HttpResponse.json([])),
];

/** Explicit deny: Chamber tools are absent on ordinary Nest boot. */
export const chamberDeniedHandlers = [
  guardedGet('/chamber-tools/stories/:id', () =>
    HttpResponse.json(
      { error: 'Chamber tools are not mounted on this API.' },
      { status: 404 },
    ),
  ),
  guardedPut('/stories/:id/chamber', () =>
    HttpResponse.json(
      { error: 'Chamber tools are not mounted on this API.' },
      { status: 404 },
    ),
  ),
];

export const storySnapshotHandlers = [
  guardedGet(`/stories/${fixtureIds.storyId}`, () =>
    HttpResponse.json(makeStorySnapshot()),
  ),
];
