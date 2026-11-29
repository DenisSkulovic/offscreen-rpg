import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import { draftIdSchema, draftSchema } from '@offscreen/story-interface/drafts';
import {
  latestOpeningSchema,
  mechanicalContentCatalogueSchema,
} from '@offscreen/story-interface/openings';
import {
  PATHNAME_HEADER,
  signInHrefFor,
} from '@/src/features/session/safe-entry-destination';
import { requireViewer } from '@/src/server/viewer';
import { nestFetch, parseNestJson } from '@/src/server/nest-reader';
import { seedAuthorizedQuery } from '@/src/server/seed-authorized-query';
import { NestTransientError } from '@/src/server/nest-errors';
import { OwnerPageBoundary } from '@/src/features/session/owner-page-boundary';
import { OpeningPreviewPanel } from '@/src/features/stories/opening/opening-preview';
import { classifyNestStatus } from '@/src/shared/api/classify-nest-status';
import { createServerQueryClient } from '@/src/shared/api/query-client';
import { queryKeys } from '@/src/shared/api/query-keys';

export default async function Preview({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const viewer = await requireViewer();
  const parsed = draftIdSchema.safeParse((await params).id);
  if (!parsed.success) notFound();
  const [draftResponse, previewResponse, catalogueResponse] = await Promise.all(
    [
      nestFetch(viewer, `/api/drafts/${parsed.data}`),
      nestFetch(viewer, `/api/drafts/${parsed.data}/openings/latest`),
      nestFetch(viewer, `/api/drafts/${parsed.data}/openings/catalogue`),
    ],
  );
  const statuses = [
    draftResponse.status,
    previewResponse.status,
    catalogueResponse.status,
  ].map(classifyNestStatus);
  if (statuses.some((status) => status.kind === 'unauthorized')) {
    redirect(signInHrefFor((await headers()).get(PATHNAME_HEADER)));
  }
  if (classifyNestStatus(draftResponse.status).kind === 'not_found') {
    notFound();
  }
  if (statuses.some((status) => status.kind !== 'success')) {
    throw new NestTransientError(
      [draftResponse, previewResponse, catalogueResponse].find(
        (response) => classifyNestStatus(response.status).kind !== 'success',
      )?.status ?? 503,
      'Preview could not be loaded',
    );
  }
  const draft = await parseNestJson(draftResponse, draftSchema);
  const preview = (await parseNestJson(previewResponse, latestOpeningSchema))
    .preview;
  const mechanicalContent = (
    await parseNestJson(catalogueResponse, mechanicalContentCatalogueSchema)
  ).entries;
  const queryClient = createServerQueryClient();
  seedAuthorizedQuery(
    queryClient,
    { queryKey: queryKeys.draftOpening(viewer.user.id, parsed.data) },
    preview,
  );
  return (
    <OwnerPageBoundary purpose="player" tag={viewer.ownerTag}>
      <HydrationBoundary state={dehydrate(queryClient)}>
        <OpeningPreviewPanel
          viewerId={viewer.user.id}
          draft={draft}
          initial={preview}
          mechanicalContent={mechanicalContent}
        />
      </HydrationBoundary>
    </OwnerPageBoundary>
  );
}
