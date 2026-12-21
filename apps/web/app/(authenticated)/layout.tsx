import { OwnerScope } from '@offscreen/authn-web';
import type { ReactNode } from 'react';
import { ParticipantHeader } from '@/src/navigation/participant-header';
import { requireUser } from '@/src/server/session';

export default async function AuthenticatedLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { ownerTag } = await requireUser();
  return (
    <OwnerScope ownerTag={ownerTag}>
      <ParticipantHeader />
      {children}
    </OwnerScope>
  );
}
