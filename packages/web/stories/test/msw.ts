import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll } from 'vitest';

/** The network of one test file; an unmocked request fails the test's read. */
export function startMockServer() {
  const server = setupServer();
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());
  return server;
}

export const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
export const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const story = (n: number, title = `Story ${n}`) => ({
  storyId: id(n),
  title,
  profileName: null,
  phase: 'completed' as const,
  firstPublished: true,
  canRead: true,
  canPlay: true,
});

const everywhere = {
  characters: 'broad',
  places: 'broad',
  groups: 'broad',
  worldElements: 'broad',
  history: 'broad',
};

/** The record `useLaunch` writes before it sends a launch. */
export const launchRecord = (operationId: string, premise = 'Fish') => ({
  kind: 'launch',
  operationId,
  initiatingUserId: 'user',
  createdAt: '2026-01-01T00:00:00.000Z',
  localDraftRef: 'offscreen.launch.user',
  selection: {
    kind: 'custom',
    premise,
    profilePin: { profileId: id(1), revisionId: id(2) },
    references: [],
    creativeSettings: {
      overrides: {},
      invention: everywhere,
      inventionPreset: 'custom',
      inventionCeiling: everywhere,
    },
    inspect: false,
  },
  consent: {
    total: '1000',
    phaseCaps: { initialization: '500', opening: '500' },
    expiresAt: '2030-01-01T00:00:00.000Z',
  },
  quoteToken: 'token',
});
