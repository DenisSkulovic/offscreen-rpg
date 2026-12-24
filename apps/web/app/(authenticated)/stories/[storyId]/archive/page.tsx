import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { HydrationBoundary } from '@tanstack/react-query';
import { PageIdentity } from '@offscreen/authn-web';
import { ArchiveScreen } from '@offscreen/library-web';
import { loadArchive } from '@offscreen/library-web/server';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Story archive' };

export default async function ArchivePage({
  params,
  searchParams,
}: PageProps<'/stories/[storyId]/archive'>) {
  const { storyId } = await params;
  const { ownerTag } = await requireUser();
  const first = await loadArchive({
    ...(await apiRequest()),
    ownerTag,
    storyId,
    searchParams: await searchParams,
  });
  if (first.kind === 'redirect') {
    redirect(first.href);
  }
  return (
    <PageIdentity ownerTag={ownerTag}>
      <HydrationBoundary state={first.state}>
        <ArchiveScreen key={storyId} storyId={storyId} ownerTag={ownerTag} />
      </HydrationBoundary>
    </PageIdentity>
  );
}
