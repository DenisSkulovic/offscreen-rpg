import { OwnerScope } from '@offscreen/authn-web';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ParticipantHeader } from '@/src/navigation/participant-header';
import { SkipLink } from '@/src/navigation/skip-link';
import { requireUser } from '@/src/server/session';

export const metadata: Metadata = { robots: { index: false } };

export default async function AuthenticatedLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { ownerTag } = await requireUser();
  return (
    <OwnerScope ownerTag={ownerTag}>
      <SkipLink />
      <ParticipantHeader />
      <div id="content" tabIndex={-1} className="outline-none">
        {children}
      </div>
    </OwnerScope>
  );
}
