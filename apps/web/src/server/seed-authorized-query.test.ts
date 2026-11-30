import { describe, expect, it } from 'vitest';
import { createServerQueryClient } from '@/src/shared/api/query-client';
import { dehydrate } from '@tanstack/react-query';
import { seedAuthorizedQuery } from './seed-authorized-query';

/**
 * Documents the TanStack contract that motivated seedAuthorizedQuery:
 * prefetchQuery must not be the Nest failure path for App Router outcomes.
 */
describe('SSR Query hydrate failure contract', () => {
  it('prefetchQuery swallows queryFn failures (negative baseline)', async () => {
    const client = createServerQueryClient();
    await expect(
      client.prefetchQuery({
        queryKey: ['fixture', 'prefetch-swallows'],
        queryFn: async () => {
          throw new Error('NEXT_NOT_FOUND');
        },
      }),
    ).resolves.toBeUndefined();
    expect(client.getQueryState(['fixture', 'prefetch-swallows'])?.status).toBe(
      'error',
    );
  });

  it('authorized read-then-seed leaves cache empty when the read fails (negative)', async () => {
    const client = createServerQueryClient();
    const key = ['fixture', 'read-first'];

    async function loadThenSeed() {
      // Simulate readNestJson / applyNestRoutePolicy throwing before seed.
      throw new Error('NEXT_NOT_FOUND');
    }

    await expect(loadThenSeed()).rejects.toThrow(/NEXT_NOT_FOUND/);
    expect(client.getQueryState(key)).toBeUndefined();
  });
});

describe('seedAuthorizedQuery', () => {
  const viewerKey = (viewerId: string) => ['fixture', 'viewer', viewerId, 'list'] as const;

  it('writes exactly the given viewer-scoped key and returns the same data', () => {
    const client = createServerQueryClient();
    const data = { items: ['a'] };
    expect(seedAuthorizedQuery(client, { queryKey: viewerKey('v1') }, data)).toBe(data);
    expect(client.getQueryData(viewerKey('v1'))).toBe(data);
    expect(client.getQueryCache().getAll()).toHaveLength(1);
    expect(client.getQueryData(viewerKey('v2'))).toBeUndefined();
  });

  it('never writes when the authorized read fails before the seed call (negative)', async () => {
    const client = createServerQueryClient();
    async function page() {
      const data = await Promise.reject(new Error('NEXT_NOT_FOUND'));
      seedAuthorizedQuery(client, { queryKey: viewerKey('v1') }, data);
    }
    await expect(page()).rejects.toThrow(/NEXT_NOT_FOUND/);
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it('a seeded client only dehydrates the seeded viewer scope; another viewer key is absent (negative)', () => {
    const client = createServerQueryClient();
    seedAuthorizedQuery(client, { queryKey: viewerKey('viewer-a') }, 'private-a');
    const keys = dehydrate(client).queries.map((q) => JSON.stringify(q.queryKey));
    expect(keys).toEqual([JSON.stringify(viewerKey('viewer-a'))]);
    expect(keys.join()).not.toContain('viewer-b');
  });
});
