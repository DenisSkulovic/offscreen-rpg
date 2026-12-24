import type { Metadata } from 'next';
import { HydrationBoundary } from '@tanstack/react-query';
import { PageIdentity } from '@offscreen/authn-web';
import { loadStoryView } from '@offscreen/story-play-web/server';
import { StoryHost } from '@story-host';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Story' };

export default async function NowPage({
  params,
}: PageProps<'/stories/[storyId]'>) {
  const { storyId } = await params;
  const { ownerTag } = await requireUser();
  const state = await loadStoryView({
    ...(await apiRequest()),
    ownerTag,
    storyId,
  });
  return (
    <PageIdentity ownerTag={ownerTag}>
      <HydrationBoundary state={state}>
        <StoryHost storyId={storyId} ownerTag={ownerTag} />
      </HydrationBoundary>
    </PageIdentity>
  );
}
