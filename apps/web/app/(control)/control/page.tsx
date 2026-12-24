import type { Metadata } from 'next';
import { AccountListScreen, ControlUnavailable } from '@offscreen/admin-web';
import { PageIdentity } from '@offscreen/authn-web';
import { requireOperator } from '@/src/server/operator-entry';

export const metadata: Metadata = { title: 'Accounts' };

export default async function ControlPage() {
  const operator = await requireOperator();
  if (!operator) {
    return <ControlUnavailable />;
  }
  const { id, ownerTag, me } = operator;
  return (
    <PageIdentity ownerTag={ownerTag}>
      <AccountListScreen
        ownerTag={ownerTag}
        userId={id}
        canFreezePlatform={me.actions.includes('platform.freeze.set')}
      />
    </PageIdentity>
  );
}
