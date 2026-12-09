import { PageIdentity } from '@offscreen/authn-web';
import { NewStoryScreen } from '@offscreen/stories-web';
import type { ExecutionMode } from '@offscreen/story-play/schemas';
import { requireUser } from '@/src/server/session';

export default async function NewStoryPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const { id, ownerTag } = await requireUser();
  const { scripted } = await searchParams;
  const requestedExecutionMode: ExecutionMode =
    scripted === 'true' ? 'scripted' : 'live';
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
