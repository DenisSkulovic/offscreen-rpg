import { PageIdentity } from '@offscreen/authn-web';
import { NewStoryScreen } from '@offscreen/stories-web';
import { requireUser } from '@/src/server/session';

export default async function NewStoryPage() {
  const { id, ownerTag } = await requireUser();
  return (
    <PageIdentity ownerTag={ownerTag}>
      <NewStoryScreen userId={id} ownerTag={ownerTag} />
    </PageIdentity>
  );
}
