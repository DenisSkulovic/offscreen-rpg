import { PageIdentity } from '@offscreen/authn-web';
import { notFound } from 'next/navigation';
import { WorkbenchScreen } from '@offscreen/story-workbench-web';
import { loadCanInspect } from '@offscreen/story-workbench-web/server';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

const one = (value: string | string[] | undefined) =>
  typeof value === 'string' ? value : undefined;

export default async function WorkbenchPage({
  params,
  searchParams,
}: PageProps<'/dev/stories/[storyId]'>) {
  const { storyId } = await params;
  const { attempt, tab } = await searchParams;
  const { ownerTag } = await requireUser();
  if (!(await loadCanInspect({ ...(await apiRequest()), ownerTag }))) {
    notFound();
  }
  return (
    <PageIdentity ownerTag={ownerTag}>
      <WorkbenchScreen
        storyId={storyId}
        ownerTag={ownerTag}
        initial={{ attempt: one(attempt), tab: one(tab) }}
      />
    </PageIdentity>
  );
}
