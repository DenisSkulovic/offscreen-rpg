import { OwnerScope } from '@offscreen/authn-web';
import type { ReactNode } from 'react';
import { requireUser } from '../../src/server/session';

export default async function AuthenticatedLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { ownerTag } = await requireUser();
  return (
    <OwnerScope key={ownerTag} ownerTag={ownerTag}>
      {children}
    </OwnerScope>
  );
}
