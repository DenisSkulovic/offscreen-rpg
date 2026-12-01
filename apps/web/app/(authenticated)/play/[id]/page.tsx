import { notFound } from 'next/navigation';
import { z } from 'zod';
import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import { storySnapshotSchema } from '@offscreen/story-interface/stories';
import { requireViewer } from '@/src/server/viewer';
import { readNestJson } from '@/src/server/nest-reader';
import { seedAuthorizedQuery } from '@/src/server/seed-authorized-query';
import { OwnerPageBoundary } from '@/src/features/session/owner-page-boundary';
import { createServerQueryClient } from '@/src/shared/api/query-client';
import { queryKeys } from '@/src/shared/api/query-keys';
import { PlayQueryBoundary } from '@/src/features/play/play-query-boundary';
import { PlayScene } from '@/src/features/play/view';

export default async function PlayPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const viewer = await requireViewer();
  const parsed = z.uuid().safeParse((await params).id);
  if (!parsed.success) {
    notFound();
  }
  const storyId = parsed.data;
  // Read through Nest route policy first so 401/404/503 propagate to Next.
  // prefetchQuery alone would swallow queryFn failures into the Query cache.
  const snapshot = await readNestJson(
    viewer,
    `/api/stories/${storyId}`,
    storySnapshotSchema,
  );
  const queryClient = createServerQueryClient();
  seedAuthorizedQuery(
    queryClient,
    { queryKey: queryKeys.storySnapshot(viewer.user.id, storyId) },
    snapshot,
  );
  return (
    <OwnerPageBoundary purpose="player" tag={viewer.ownerTag}>
      <HydrationBoundary state={dehydrate(queryClient)}>
        <PlayQueryBoundary>
          <PlayScene
            key={storyId}
            viewerId={viewer.user.id}
            storyId={storyId}
          />
        </PlayQueryBoundary>
      </HydrationBoundary>
    </OwnerPageBoundary>
  );
}
