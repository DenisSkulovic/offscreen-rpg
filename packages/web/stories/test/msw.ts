import { setupServer } from 'msw/node';
import { HttpResponse } from 'msw';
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

export const story = (
  n: number,
  title = `Story ${String(n)}`,
  state: 'being_started' | 'opening_failed' | 'playable' = 'playable',
) => ({ storyId: id(n), title, state });

/** The record `useStart` writes before it sends a start. */
export const startRecord = (clientKey: string, prompt = 'Fish') => ({
  clientKey,
  mode: 'live',
  maximum: '0',
  source: { kind: 'prompt', prompt },
});

/** A refusal's problem document with its status. */
export const refusal = (status: number, code: string, more = {}) =>
  HttpResponse.json(
    { type: 'about:blank', title: 'Refused', status, code, ...more },
    { status },
  );
