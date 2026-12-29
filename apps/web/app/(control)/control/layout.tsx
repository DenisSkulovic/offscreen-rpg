import { ControlShell, ControlUnavailable } from '@offscreen/admin-web';
import { OwnerScope } from '@offscreen/authn-web';
import { TypedTextGuard } from '@offscreen/stories-web';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SkipLink } from '@/src/navigation/skip-link';
import { requireOperator } from '@/src/server/operator-entry';

export const metadata: Metadata = { robots: { index: false } };

export default async function ControlLayout({
  children,
}: {
  children: ReactNode;
}) {
  const operator = await requireOperator();
  if (!operator) {
    return <ControlUnavailable />;
  }
  const { ownerTag, accountTag, me } = operator;
  return (
    <OwnerScope ownerTag={ownerTag}>
      <TypedTextGuard accountTag={accountTag} />
      <SkipLink />
      <ControlShell environment={me.environment}>
        <div id="content">{children}</div>
      </ControlShell>
    </OwnerScope>
  );
}
