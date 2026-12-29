import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ParticipantHeader } from '@/src/navigation/participant-header';
import { SkipLink } from '@/src/navigation/skip-link';
import { requireUser } from '@/src/server/session';
import { ParticipantScope } from '@/src/session/participant-scope';

export const metadata: Metadata = { robots: { index: false } };

export default async function AuthenticatedLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { ownerTag, accountTag } = await requireUser();
  return (
    <ParticipantScope ownerTag={ownerTag} accountTag={accountTag}>
      <SkipLink />
      <ParticipantHeader />
      <div id="content">{children}</div>
    </ParticipantScope>
  );
}
