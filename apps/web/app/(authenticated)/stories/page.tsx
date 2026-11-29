import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import { storyListSchema } from '@offscreen/story-interface/stories';
import { draftListSchema } from '@offscreen/story-interface/drafts';
import { LiveStoryList } from '@/src/features/stories/library/live-story-list';
import { DraftList } from '@/src/features/stories/library/draft-list';
import Link from 'next/link';
import { requireViewer } from '@/src/server/viewer';
import { readNestJson } from '@/src/server/nest-reader';
import { seedAuthorizedQuery } from '@/src/server/seed-authorized-query';
import { OwnerPageBoundary } from '@/src/features/session/owner-page-boundary';
import { SignOutButton } from '@/src/features/session/sign-out-button';
import { SessionRefresh } from '@/src/features/session/session-refresh';
import { createServerQueryClient } from '@/src/shared/api/query-client';
import { storiesListInfiniteOptions } from '@/src/shared/api/stories-list-query';
import { draftsListInfiniteOptions } from '@/src/shared/api/drafts-list-query';
import '@/src/features/stories/stories-library.css';
import { StoriesHomeActions } from '@/src/features/stories/library/stories-home-actions';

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
  seedAuthorizedQuery(queryClient, storiesListInfiniteOptions(viewerId), {
    pages: [stories],
    pageParams: [null],
  });
  seedAuthorizedQuery(queryClient, draftsListInfiniteOptions(viewerId), {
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
            <nav className="stories-library__nav" aria-label="Player home">
              <span aria-current="page">Your stories</span>
              <Link href="/stories/new">Create story</Link>
              <Link href="/demo">Try preview</Link>
            </nav>
            <div className="stories-library__account">
              <SignOutButton />
            </div>
          </header>
          <h1 className="stories-library__title">Your stories</h1>
          <p className="stories-library__lede">
            Return to a saved life, or continue shaping a draft. Live stories
            and unfinished creation stay separate. List status comes only from
            the server — nothing here invents progress.
          </p>
          <StoriesHomeActions />
          <LiveStoryList viewerId={viewerId} />
          <DraftList viewerId={viewerId} />
        </main>
      </HydrationBoundary>
    </OwnerPageBoundary>
  );
}
