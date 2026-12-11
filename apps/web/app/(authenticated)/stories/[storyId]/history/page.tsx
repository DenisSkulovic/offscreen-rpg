import type { Metadata } from 'next';
import { PageIdentity } from '@offscreen/authn-web';
import { JournalScreen } from '@offscreen/story-play-web';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Journal' };

export default async function JournalPage({
  params,
}: PageProps<'/stories/[storyId]/history'>) {
  const { storyId } = await params;
  const { ownerTag } = await requireUser();
  return (
    <PageIdentity ownerTag={ownerTag}>
      <JournalScreen storyId={storyId} ownerTag={ownerTag} />
    </PageIdentity>
  );
}
