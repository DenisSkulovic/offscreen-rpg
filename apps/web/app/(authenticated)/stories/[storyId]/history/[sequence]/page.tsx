import type { Metadata } from 'next';
import { PageIdentity } from '@offscreen/authn-web';
import { PublicationScreen } from '@offscreen/story-play-web';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Passage' };

export default async function PublicationPage({
  params,
}: PageProps<'/stories/[storyId]/history/[sequence]'>) {
  const { storyId, sequence } = await params;
  const { ownerTag } = await requireUser();
  return (
    <PageIdentity ownerTag={ownerTag}>
      <PublicationScreen
        storyId={storyId}
        sequence={sequence}
        ownerTag={ownerTag}
      />
    </PageIdentity>
  );
}
