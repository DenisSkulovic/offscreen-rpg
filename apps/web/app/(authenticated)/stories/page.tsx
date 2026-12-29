import type { Metadata } from 'next';
import { HydrationBoundary } from '@tanstack/react-query';
import { PageIdentity } from '@offscreen/authn-web';
import { MyStoriesScreen } from '@offscreen/stories-web';
import { loadStories } from '@offscreen/stories-web/server';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'My stories' };

export default async function MyStoriesPage() {
  const { ownerTag, accountTag } = await requireUser();
  const state = await loadStories({
    ...(await apiRequest()),
    ownerTag,
  });
  return (
    <PageIdentity ownerTag={ownerTag}>
      <HydrationBoundary state={state}>
        <MyStoriesScreen ownerTag={ownerTag} accountTag={accountTag} />
      </HydrationBoundary>
    </PageIdentity>
  );
}
