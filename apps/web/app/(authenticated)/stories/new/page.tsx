import { NewStoryScreen } from '@offscreen/stories-web';
import { requireUser } from '../../../../src/server/session';

export default async function NewStoryPage() {
  const { id, ownerTag } = await requireUser();
  return <NewStoryScreen userId={id} ownerTag={ownerTag} />;
}
