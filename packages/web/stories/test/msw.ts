import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll } from 'vitest';

/** The network of one test file; an unmocked request fails the test's read. */
export function startMockServer() {
  const server = setupServer();
  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });
  afterEach(() => {
    server.resetHandlers();
  });
  afterAll(() => {
    server.close();
  });
  return server;
}

export const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
export const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const story = (n: number, title = `Story ${String(n)}`) => ({
  storyId: id(n),
  title,
  profileName: null,
  phase: 'completed' as const,
  firstPublished: true,
  canRead: true,
  canPlay: true,
});

/** The record `useLaunch` writes before it sends a start. */
export const launchRecord = (launchId: string, premise = 'Fish') => ({
  launchId,
  quoteToken: 'token',
  selection: { kind: 'custom', premise },
});
