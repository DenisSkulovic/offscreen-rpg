import { ControlShell, ControlUnavailable } from '@offscreen/admin-web';
import { loadAdminEntry } from '@offscreen/admin-web/server';
import { OwnerScope } from '@offscreen/authn-web';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export default async function ControlLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { ownerTag } = await requireUser();
  const entry = await loadAdminEntry({ ...(await apiRequest()), ownerTag });
  if (entry.status === 'denied') {
    notFound();
  }
  if (entry.status === 'unavailable') {
    return <ControlUnavailable />;
  }
  return (
    <OwnerScope ownerTag={ownerTag}>
      <ControlShell environment={entry.me.environment}>{children}</ControlShell>
    </OwnerScope>
  );
}
