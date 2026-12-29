import type { Metadata } from 'next';
import { AccountDetailScreen, ControlUnavailable } from '@offscreen/admin-web';
import { PageIdentity } from '@offscreen/authn-web';
import { requireOperator } from '@/src/server/operator-entry';

export const metadata: Metadata = { title: 'Account details' };

export default async function ControlAccountPage({
  params,
}: PageProps<'/control/[userId]'>) {
  // Next hands the segment over encoded, and refuses one that is no encoding itself.
  const userId = decodeURIComponent((await params).userId);
  const operator = await requireOperator();
  if (!operator) {
    return <ControlUnavailable />;
  }
  const { id, ownerTag, me } = operator;
  return (
    <PageIdentity ownerTag={ownerTag}>
      <AccountDetailScreen
        key={userId}
        ownerTag={ownerTag}
        targetUserId={userId}
        canSetAllowance={me.actions.includes('account.allowance.set')}
        // The local profile grants the summary of the operator's own account only.
        canReadSummary={
          userId === id && me.actions.includes('account.summary.read')
        }
      />
    </PageIdentity>
  );
}
