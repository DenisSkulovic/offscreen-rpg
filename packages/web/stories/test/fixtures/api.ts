import { http, HttpResponse } from 'msw';

export const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
export const RECORD_KEY = `offscreen.start.${OWNER_TAG}`;
export const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const story = (
  n: number,
  title = `Story ${String(n)}`,
  state: 'being_started' | 'opening_failed' | 'playable' = 'playable',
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
  maximum: '0',
  prompt,
});

export const storedRecord = () => window.sessionStorage.getItem(RECORD_KEY);

/** A refusal's problem document with its status. */
export const refusal = (status: number, code: string, more = {}) =>
  HttpResponse.json(
    { type: 'about:blank', title: 'Refused', status, code, ...more },
    { status },
  );

export const template = (key: string, title: string, text?: string) => ({
  key,
  version: 1,
  digest: 'abc',
  title,
  summary: `About ${title}`,
  ...(text === undefined ? {} : { text }),
});

export const templates = () => [
  template('fish', 'Fish', 'The fish strike.'),
  template('light', 'Lighthouse', 'A keeper waits.'),
  template('empty', 'Empty'),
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
