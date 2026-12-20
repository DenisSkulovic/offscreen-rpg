import type { Metadata } from 'next';
import { PageIdentity } from '@offscreen/authn-web';
import { BillingScreen } from '@offscreen/billing-web';
import { loadBilling } from '@offscreen/billing-web/server';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Membership' };

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ownerTag } = await requireUser();
  const initial = await loadBilling({ ...(await apiRequest()), ownerTag });
  const { checkout } = await searchParams;
  return (
    <PageIdentity ownerTag={ownerTag}>
      <BillingScreen
        ownerTag={ownerTag}
        initial={initial}
        returned={checkout === 'returned'}
      />
    </PageIdentity>
  );
}
