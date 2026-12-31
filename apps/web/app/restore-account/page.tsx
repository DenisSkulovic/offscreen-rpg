import type { Metadata } from 'next';
import { PageIdentity, RestoreAccountScreen } from '@offscreen/authn-web';
import { requireClosure } from '@/src/server/session';
import { AccountScope } from '@/src/session/account-scope';

export const metadata: Metadata = {
  title: 'Restore your account',
  robots: { index: false },
};

export default async function RestoreAccountPage() {
  const { closure, over } = await requireClosure();
  const { ownerTag, accountTag } = closure;
  return (
    <AccountScope ownerTag={ownerTag} accountTag={accountTag}>
      <PageIdentity ownerTag={ownerTag}>
        <RestoreAccountScreen closure={closure} over={over} />
      </PageIdentity>
    </AccountScope>
  );
}
