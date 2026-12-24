import { ControlShell, ControlUnavailable } from '@offscreen/admin-web';
import { OwnerScope } from '@offscreen/authn-web';
import type { ReactNode } from 'react';
import { requireOperator } from '@/src/server/operator-entry';

export default async function ControlLayout({
  children,
}: {
  children: ReactNode;
}) {
  const operator = await requireOperator();
  if (!operator) {
    return <ControlUnavailable />;
  }
  const { ownerTag, me } = operator;
  return (
    <OwnerScope ownerTag={ownerTag}>
      <ControlShell environment={me.environment}>{children}</ControlShell>
    </OwnerScope>
  );
}
