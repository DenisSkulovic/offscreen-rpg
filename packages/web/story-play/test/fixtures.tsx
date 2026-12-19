import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import type { Passage, StoryView } from '@offscreen/story-play/renewal/schemas';

export const STORY = '11111111-1111-4111-8111-111111111111';
export const ORIGIN = 'http://localhost:3000';
export const API = `${ORIGIN}/api/stories/${STORY}`;
export const OWNER = 'v1.player.tag';

export const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const passage = (n: number, text: string): Passage => ({
  number: n,
  text,
  content: 'present',
  options: [{ label: 'Open the door' }, { label: 'Walk away', risk: 'Costly' }],
  provenance: 'storyteller',
  profile: null,
  settings: {},
  edition: 0,
  publishedAt: '2026-12-07T00:00:00.000Z',
});

export const view = (
  current: Passage | null,
  over: Partial<StoryView> = {},
): StoryView => ({
  storyId: STORY,
  title: 'The Lagoon',
  mode: 'live',
  passage: current,
  continuation: null,
  next: current ? { maximum: '12000' } : null,
  ...over,
});

export const problem = (
  status: number,
  code: string,
  extra: Record<string, string> = {},
) =>
  HttpResponse.json(
    { type: 'about:blank', status, code, ...extra },
    { status, headers: { 'content-type': 'application/problem+json' } },
  );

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
