import type { Metadata } from 'next';
import { HydrationBoundary } from '@tanstack/react-query';
import { PageIdentity } from '@offscreen/authn-web';
import { HomeScreen } from '@offscreen/stories-web';
import { loadStories } from '@offscreen/stories-web/server';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Home' };

export default async function HomePage() {
  const { ownerTag, accountTag } = await requireUser();
  const state = await loadStories({
    ...(await apiRequest()),
    ownerTag,
  });
  return (
    <PageIdentity ownerTag={ownerTag}>
      <HydrationBoundary state={state}>
        <HomeScreen ownerTag={ownerTag} accountTag={accountTag} />
      </HydrationBoundary>
    </PageIdentity>
  );
}
