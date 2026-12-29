import type { Metadata } from 'next';
import { PageIdentity } from '@offscreen/authn-web';
import { LaunchHost } from '@story-host';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Starting a story' };

export default async function StartStatusPage({
  params,
}: PageProps<'/stories/starts/[clientKey]'>) {
  const { clientKey } = await params;
  const { ownerTag, accountTag } = await requireUser();
  return (
    <PageIdentity ownerTag={ownerTag}>
      <LaunchHost
        key={clientKey}
        clientKey={clientKey}
        ownerTag={ownerTag}
        accountTag={accountTag}
      />
    </PageIdentity>
  );
}
