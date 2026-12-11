import type { Metadata } from 'next';
import { PageIdentity } from '@offscreen/authn-web';
import { notFound } from 'next/navigation';
import { WorkbenchScreen } from '@offscreen/story-workbench-web';
import { loadCanInspect } from '@offscreen/story-workbench-web/server';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Workbench' };

const one = (value: string | string[] | undefined) =>
  typeof value === 'string' ? value : undefined;

/**
 * Local development only (`page.dev.tsx`, see next.config.ts). The props are written out
 * because Next generates no `PageProps` for a route that ordinary builds do not have.
 */
export default async function WorkbenchPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ storyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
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
