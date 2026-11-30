import { notFound } from 'next/navigation';
import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import { draftIdSchema, draftSchema } from '@offscreen/story-interface/drafts';
import { requireViewer } from '@/src/server/viewer';
import { readNestJson } from '@/src/server/nest-reader';
import { seedAuthorizedQuery } from '@/src/server/seed-authorized-query';
import { OwnerPageBoundary } from '@/src/features/session/owner-page-boundary';
import { DraftEditor } from '@/src/features/stories/drafts/draft-editor';
import { mechanicalContentCatalogueSchema } from '@offscreen/story-interface/openings';
import { createServerQueryClient } from '@/src/shared/api/query-client';
import { queryKeys } from '@/src/shared/api/query-keys';

export default async function SavedDraft({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const viewer = await requireViewer();
  const parsed = draftIdSchema.safeParse((await params).id);
  if (!parsed.success) notFound();
  // Draft ownership/404 before catalogue so a missing draft cannot surface as 5xx.
  const draft = await readNestJson(
    viewer,
    `/api/drafts/${parsed.data}`,
    draftSchema,
  );
  const catalogue = await readNestJson(
    viewer,
    `/api/drafts/${parsed.data}/openings/catalogue`,
    mechanicalContentCatalogueSchema,
  );
  const queryClient = createServerQueryClient();
  seedAuthorizedQuery(
    queryClient,
    { queryKey: queryKeys.draft(viewer.user.id, parsed.data) },
    draft,
  );
  return (
    <OwnerPageBoundary purpose="player" tag={viewer.ownerTag}>
      <HydrationBoundary state={dehydrate(queryClient)}>
        <DraftEditor
          viewerId={viewer.user.id}
          id={parsed.data}
          initial={draft}
          preparedStarts={catalogue.entries}
        />
      </HydrationBoundary>
    </OwnerPageBoundary>
  );
}
