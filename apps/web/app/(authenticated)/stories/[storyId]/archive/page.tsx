import type { Metadata } from 'next';
import { PageIdentity } from '@offscreen/authn-web';
import { ArchiveScreen } from '@offscreen/library-web';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Story archive' };

const one = (value: string | string[] | undefined) =>
  typeof value === 'string' ? value : undefined;

export default async function ArchivePage({
  params,
  searchParams,
}: PageProps<'/stories/[storyId]/archive'>) {
  const { storyId } = await params;
  const { publication, document, version } = await searchParams;
  const { ownerTag } = await requireUser();
  return (
    <PageIdentity ownerTag={ownerTag}>
      <ArchiveScreen
        key={storyId}
        storyId={storyId}
        ownerTag={ownerTag}
        initial={{
          publication: one(publication),
          document: one(document),
          version: one(version),
        }}
      />
    </PageIdentity>
  );
}
