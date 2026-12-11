import type { Metadata } from 'next';
import { PageIdentity } from '@offscreen/authn-web';
import { NewStoryScreen } from '@offscreen/stories-web';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'New story' };

export default async function NewStoryPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const { id, ownerTag } = await requireUser();
  const { scripted } = await searchParams;
  const requestedExecutionMode = scripted === 'true' ? 'scripted' : 'live';
  return (
    <PageIdentity ownerTag={ownerTag}>
      <NewStoryScreen
        userId={id}
        ownerTag={ownerTag}
        requestedExecutionMode={requestedExecutionMode}
      />
    </PageIdentity>
  );
}
