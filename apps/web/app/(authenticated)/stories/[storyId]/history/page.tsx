import { JournalScreen } from '@offscreen/story-play-web';
import { requireUser } from '../../../../../src/server/session';

export default async function JournalPage({
  params,
}: PageProps<'/stories/[storyId]/history'>) {
  const { storyId } = await params;
  const { ownerTag } = await requireUser();
  return <JournalScreen storyId={storyId} ownerTag={ownerTag} />;
}
