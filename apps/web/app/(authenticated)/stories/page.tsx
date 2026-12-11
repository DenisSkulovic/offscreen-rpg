import type { Metadata } from 'next';
import { PageIdentity } from '@offscreen/authn-web';
import { MyStoriesScreen } from '@offscreen/stories-web';
import { loadFirstStoryPage } from '@offscreen/stories-web/server';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'My stories' };

export default async function MyStoriesPage() {
  const { ownerTag } = await requireUser();
  const initialPage = await loadFirstStoryPage({
    ...(await apiRequest()),
    ownerTag,
  });
  return (
    <PageIdentity ownerTag={ownerTag}>
      <MyStoriesScreen ownerTag={ownerTag} initialPage={initialPage} />
    </PageIdentity>
  );
}
