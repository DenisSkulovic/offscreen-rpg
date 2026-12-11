import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import type { Publication, StoryView } from '@offscreen/story-play/schemas';

export const STORY = '11111111-1111-4111-8111-111111111111';
export const ORIGIN = 'http://localhost:3000';
export const API = `${ORIGIN}/api/stories/${STORY}`;
export const OWNER = 'v1.player.tag';

export const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const publication = (n: number, text: string): Publication => ({
  id: uuid(n),
  sequence: n,
  passageOrdinal: n,
  paragraphs: [{ id: 'p1', text }],
  offeredIntentions: [
    { ordinal: 0, label: 'Open the door' },
    { ordinal: 1, label: 'Walk away' },
  ],
});

export const view = (
  version: string,
  passage: Publication | null,
  over: Partial<StoryView> = {},
): StoryView => ({
  storyId: STORY,
  title: 'The Lagoon',
  version: version.repeat(64),
  phase: 'completed',
  publication: passage,
  activeOperation: null,
  actions: passage ? { choose: { expectedPublicationId: passage.id } } : {},
  ...over,
});

export const problem = (status: number, code: string) =>
  HttpResponse.json(
    { type: 'about:blank', status, code },
    { status, headers: { 'content-type': 'application/problem+json' } },
  );

/** Quotes answer with a new command key each time, as the server binds them. */
export function quoteHandler(total: () => string = () => '12000') {
  let minted = 100;
  const keys: string[] = [];
  const handler = http.post(`${API}/quotes`, () => {
    const commandKey = uuid(++minted);
    keys.push(commandKey);
    return HttpResponse.json({
      commandKey,
      quoteToken: `token-${String(minted)}`,
      phaseCaps: { continuation: total() },
      total: total(),
      expiresAt: '2030-01-01T00:00:00.000Z',
    });
  });
  return { handler, keys };
}

export function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const result = render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
  return { client, ...result };
}

/** Stands in for the browser stream; it stays silent unless a test drives it. */
export class FakeEventSource extends EventTarget {
  static opened: FakeEventSource[] = [];
  closed = false;
  constructor(readonly url: string) {
    super();
    FakeEventSource.opened.push(this);
  }
  close() {
    this.closed = true;
  }
  send(data: unknown, name = 'message') {
    act(() => {
      this.dispatchEvent(
        new MessageEvent(name, { data: JSON.stringify(data) }),
      );
    });
  }
  fail() {
    act(() => {
      this.dispatchEvent(new Event('error'));
    });
  }
}
