import type { Metadata } from 'next';
import { PageIdentity } from '@offscreen/authn-web';
import { HomeScreen } from '@offscreen/stories-web';
import { loadHome } from '@offscreen/stories-web/server';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Home' };

export default async function HomePage() {
  const { id, ownerTag } = await requireUser();
  const initialHome = await loadHome({ ...(await apiRequest()), ownerTag });
  return (
    <PageIdentity ownerTag={ownerTag}>
      <HomeScreen userId={id} ownerTag={ownerTag} initialHome={initialHome} />
    </PageIdentity>
  );
}
