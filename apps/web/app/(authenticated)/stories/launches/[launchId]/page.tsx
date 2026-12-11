import type { Metadata } from 'next';
import { PageIdentity } from '@offscreen/authn-web';
import { LaunchHost } from '@story-host';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Starting a story' };

export default async function LaunchStatusPage({
  params,
}: PageProps<'/stories/launches/[launchId]'>) {
  const { launchId } = await params;
  const { id, ownerTag } = await requireUser();
  return (
    <PageIdentity ownerTag={ownerTag}>
      <LaunchHost launchId={launchId} userId={id} ownerTag={ownerTag} />
    </PageIdentity>
  );
}
