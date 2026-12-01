import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import { storyListSchema } from '@offscreen/story-interface/stories';
import { draftListSchema } from '@offscreen/story-interface/drafts';
import { PlayerStoryLibrary } from '@/src/features/stories/library/player-story-library';
import { requireViewer } from '@/src/server/viewer';
import { readNestJson } from '@/src/server/nest-reader';
import { seedAuthorizedQuery } from '@/src/server/seed-authorized-query';
import { OwnerPageBoundary } from '@/src/features/session/owner-page-boundary';
import { SignOutButton } from '@/src/features/session/sign-out-button';
import { SessionRefresh } from '@/src/features/session/session-refresh';
import { createServerQueryClient } from '@/src/shared/api/query-client';
import { queryKeys } from '@/src/shared/api/query-keys';
import '@/src/features/stories/stories-library.css';

export default async function Stories() {
  const viewer = await requireViewer();
  const viewerId = viewer.user.id;
  const queryClient = createServerQueryClient();
  // Authorized initial pages load outside Query prefetch so redirect/notFound/owner
  // failures propagate; seed the exact infinite shape under the existing keys.
  const [stories, drafts] = await Promise.all([
    readNestJson(viewer, '/api/stories', storyListSchema),
    readNestJson(viewer, '/api/drafts', draftListSchema),
  ]);
  seedAuthorizedQuery(queryClient, { queryKey: queryKeys.storiesList(viewerId) }, {
    pages: [stories],
    pageParams: [null],
  });
  seedAuthorizedQuery(queryClient, { queryKey: queryKeys.draftsList(viewerId) }, {
    pages: [drafts],
    pageParams: [null],
  });
  return (
    <OwnerPageBoundary purpose="player" tag={viewer.ownerTag}>
      <HydrationBoundary state={dehydrate(queryClient)}>
        <main className="stories-library">
          <SessionRefresh />
          <header className="stories-library__chrome">
            <div className="stories-library__identity">
              <p className="stories-library__brand">Offscreen RPG</p>
              <p className="stories-library__viewer" title={viewer.user.name}>
                {viewer.user.name}
              </p>
            </div>
            <div className="stories-library__account">
              <SignOutButton />
            </div>
          </header>
          <PlayerStoryLibrary viewerId={viewerId} />
        </main>
      </HydrationBoundary>
    </OwnerPageBoundary>
  );
}
