import { AccountScreen } from '@offscreen/authn-web';
import { requireUser } from '../../../src/server/session';

export default async function AccountPage() {
  return <AccountScreen user={await requireUser()} />;
}
