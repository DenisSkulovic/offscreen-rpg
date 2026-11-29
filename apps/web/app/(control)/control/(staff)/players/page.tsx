import { HydrationBoundary, dehydrate } from '@tanstack/react-query';
import {
  playerSummaryEnvelopeV1Schema,
  type PlayerSummaryEnvelopeV1,
} from '@offscreen/admin-interface/admin';
import { requireAdminActor } from '@/src/server/admin-actor';
import { readNestJson } from '@/src/server/nest-reader';
import { seedAuthorizedQuery } from '@/src/server/seed-authorized-query';
import { OwnerPageBoundary } from '@/src/features/session/owner-page-boundary';
import { createServerQueryClient } from '@/src/shared/api/query-client';
import { adminQueryKeys } from '@/src/features/admin/admin-query-keys';
import { AdminPlayerLookup } from '@/src/features/admin/player-lookup';

const REF_ID = /^[A-Za-z0-9_-]{1,128}$/;

export default async function ControlPlayersPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const { self, cookie, purpose, ownerTag } = await requireAdminActor();
  const { ref: refRaw } = await searchParams;
  const ref =
    typeof refRaw === 'string' && REF_ID.test(refRaw.trim())
      ? refRaw.trim()
      : null;

  const queryClient = createServerQueryClient();
  let initialSummary: PlayerSummaryEnvelopeV1 | null = null;

  if (ref) {
    // Only a true concealed 404 yields null; other failures propagate.
    initialSummary = await readNestJson(
      { cookie, purpose, ownerTag },
      `/api/admin/players/${encodeURIComponent(ref)}`,
      playerSummaryEnvelopeV1Schema,
      { optional: true },
    );
    if (initialSummary) {
      seedAuthorizedQuery(
        queryClient,
        {
          queryKey: adminQueryKeys.playerSummary(
            self.staffPrincipalId,
            self.accessEpoch,
            ref,
          ),
        },
        initialSummary,
      );
      seedAuthorizedQuery(
        queryClient,
        {
          queryKey: adminQueryKeys.playerSearch(
            self.staffPrincipalId,
            self.accessEpoch,
            ref,
          ),
        },
        {
          version: 1 as const,
          items: [
            {
              id: initialSummary.data.id,
              createdAt: initialSummary.data.createdAt,
              status: initialSummary.data.status,
            },
          ],
          limit: 1,
          nextCursor: null,
        },
      );
    }
    // 404 / empty: render client lookup without confirming existence in SSR.
  }

  return (
    <OwnerPageBoundary purpose="staff" tag={ownerTag}>
      <main>
        <h1>Players</h1>
        {initialSummary ? (
          <p>
            Authorized summary for {initialSummary.data.id} is included in this
            response.
          </p>
        ) : null}
        <HydrationBoundary state={dehydrate(queryClient)}>
          <AdminPlayerLookup self={self} initialRef={ref ?? ''} />
        </HydrationBoundary>
      </main>
    </OwnerPageBoundary>
  );
}
