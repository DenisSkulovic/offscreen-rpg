import { Page, PageHeader } from '@offscreen/design-system';
import { GrantedAccounts } from '../components/granted-accounts';
import { OpenAccount } from '../components/open-account';
import { PlatformFreeze } from '../components/platform-freeze';
import { UsageAccounts } from '../components/usage-accounts';

interface AccountListScreenProps {
  ownerTag: string;
  /** The signed-in user, whose own account is marked. */
  userId: string;
  /** The operator holds the platform freeze grant; the server checks it. */
  canFreezePlatform: boolean;
}

/** The accounts granted by name, the platform's freeze and Usage's account records. */
export function AccountListScreen({
  ownerTag,
  userId,
  canFreezePlatform,
}: AccountListScreenProps) {
  return (
    <Page width="wide">
      <PageHeader title="Accounts" />
      <OpenAccount />
      <GrantedAccounts ownerTag={ownerTag} userId={userId} />
      {canFreezePlatform && <PlatformFreeze ownerTag={ownerTag} />}
      <UsageAccounts ownerTag={ownerTag} userId={userId} />
    </Page>
  );
}
