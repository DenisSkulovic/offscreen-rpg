import type { Metadata } from 'next';
import { HydrationBoundary } from '@tanstack/react-query';
import { PageIdentity } from '@offscreen/authn-web';
import { BillingScreen, readBillingAddress } from '@offscreen/billing-web';
import { loadBilling } from '@offscreen/billing-web/server';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Membership' };

export default async function BillingPage({
  searchParams,
}: PageProps<'/account/billing'>) {
  const { ownerTag } = await requireUser();
  const { returned } = readBillingAddress(await searchParams);
  const state = await loadBilling({ ...(await apiRequest()), ownerTag });
  return (
    <PageIdentity ownerTag={ownerTag}>
      <HydrationBoundary state={state}>
        <BillingScreen ownerTag={ownerTag} returned={returned} />
      </HydrationBoundary>
    </PageIdentity>
  );
}
