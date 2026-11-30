import type { ReactNode } from 'react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import { queryKeys } from '@/src/shared/api/query-keys';
import { OwnerFenceContext, type OwnerRef } from '@/src/shared/api/web-owner';
import { makeBoundOwner } from './web-owner-fixture';

/**
 * Mount one story under its own explicit synthetic owner: a fresh fence, a fresh
 * QueryClient associated with that fence, and an initial active capture, all from
 * the shared 08 fixture factory. There is no default owner: `owner` is required and a
 * missing one refuses, so a test context cannot silently run under a fallback owner.
 */
export function renderWithStoryQuery(
  ui: (args: { viewerId: string; storyId: string }) => ReactNode,
  story: StorySnapshot,
  viewerId = 'viewer-test',
  owner?: OwnerRef,
) {
  if (!owner) {
    throw new Error('renderWithStoryQuery requires an explicit synthetic owner');
  }
  const bound = makeBoundOwner(owner);
  bound.queryClient.setQueryData(
    queryKeys.storySnapshot(viewerId, story.id),
    story,
  );
  return {
    queryClient: bound.queryClient,
    fence: bound.fence,
    capture: bound.capture,
    element: (
      <OwnerFenceContext.Provider value={bound.fence}>
        <QueryClientProvider client={bound.queryClient}>
          {ui({ viewerId, storyId: story.id })}
        </QueryClientProvider>
      </OwnerFenceContext.Provider>
    ),
  };
}

export function seedStoryQuery(
  queryClient: QueryClient,
  viewerId: string,
  story: StorySnapshot,
) {
  queryClient.setQueryData(queryKeys.storySnapshot(viewerId, story.id), story);
}
