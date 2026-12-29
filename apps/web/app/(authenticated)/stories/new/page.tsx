import type { Metadata } from 'next';
import { PageIdentity } from '@offscreen/authn-web';
import { NewStoryScreen } from '@offscreen/stories-web';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'New story' };

export default async function NewStoryPage() {
  const { ownerTag, accountTag } = await requireUser();
  return (
    <PageIdentity ownerTag={ownerTag}>
      <NewStoryScreen ownerTag={ownerTag} accountTag={accountTag} />
    </PageIdentity>
  );
}
