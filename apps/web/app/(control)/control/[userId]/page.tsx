import type { Metadata } from 'next';
import { AccountDetailScreen, ControlUnavailable } from '@offscreen/admin-web';
import { loadAdminEntry } from '@offscreen/admin-web/server';
import { PageIdentity } from '@offscreen/authn-web';
import { notFound } from 'next/navigation';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Account details' };

export default async function ControlAccountPage({
  params,
}: PageProps<'/control/[userId]'>) {
  const { userId } = await params;
  const { id, ownerTag } = await requireUser();
  const entry = await loadAdminEntry({ ...(await apiRequest()), ownerTag });
  if (entry.status === 'denied') {
    notFound();
  }
  if (entry.status === 'unavailable') {
    return <ControlUnavailable />;
  }
  return (
    <PageIdentity ownerTag={ownerTag}>
      <AccountDetailScreen
        key={userId}
        ownerTag={ownerTag}
        targetUserId={userId}
        canSetAllowance={entry.me.actions.includes('account.allowance.set')}
        // The local profile grants the summary of the operator's own account only.
        canReadSummary={
          userId === id && entry.me.actions.includes('account.summary.read')
        }
      />
    </PageIdentity>
  );
}
