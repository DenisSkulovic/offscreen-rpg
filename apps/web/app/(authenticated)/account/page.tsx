import { AccountScreen, PageIdentity } from '@offscreen/authn-web';
import { requireUser } from '@/src/server/session';

export default async function AccountPage() {
  const user = await requireUser();
  const { ownerTag } = user;
  return (
    <PageIdentity ownerTag={ownerTag}>
      <AccountScreen user={user} />
    </PageIdentity>
  );
}
