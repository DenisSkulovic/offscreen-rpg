import { ControlShell, ControlUnavailable } from '@offscreen/admin-web';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SkipLink } from '@/src/navigation/skip-link';
import { requireOperator } from '@/src/server/operator-entry';
import { AccountScope } from '@/src/session/account-scope';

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
    <AccountScope ownerTag={ownerTag} accountTag={accountTag}>
      <SkipLink />
      <ControlShell environment={me.environment}>
        <div id="content">{children}</div>
      </ControlShell>
    </AccountScope>
  );
}
