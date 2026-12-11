import type { Metadata } from 'next';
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
  const { id, ownerTag } = await requireUser();
  const initial = await loadStoryView({
    ...(await apiRequest()),
    ownerTag,
    storyId,
  });
  return (
    <PageIdentity ownerTag={ownerTag}>
      <StoryHost
        storyId={storyId}
        userId={id}
        ownerTag={ownerTag}
        initial={initial}
      />
    </PageIdentity>
  );
}
