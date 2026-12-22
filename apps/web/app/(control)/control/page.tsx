import type { Metadata } from 'next';
import { AccountListScreen, ControlUnavailable } from '@offscreen/admin-web';
import { loadAdminEntry } from '@offscreen/admin-web/server';
import { PageIdentity } from '@offscreen/authn-web';
import { notFound } from 'next/navigation';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Accounts' };

export default async function ControlPage() {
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
      <AccountListScreen
        ownerTag={ownerTag}
        userId={id}
        canFreezePlatform={entry.me.actions.includes('platform.freeze.set')}
      />
    </PageIdentity>
  );
}
