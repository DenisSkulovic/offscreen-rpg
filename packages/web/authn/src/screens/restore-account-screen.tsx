import type { AccountClosure } from '@offscreen/authn/schemas';
import { Page, PageHeader } from '@offscreen/design-system';
import { RestoreAccount } from '../components/restore-account';
import { SignOutButton } from '../components/sign-out-button';

interface RestoreAccountScreenProps {
  closure: AccountClosure;
  /** The time to restore had passed when the server read the closure. */
  over: boolean;
}

export function RestoreAccountScreen({
  closure,
  over,
}: RestoreAccountScreenProps) {
  return (
    <Page width="form">
      <PageHeader title="Your account is deleted" />
      <RestoreAccount closure={closure} over={over} />
      <SignOutButton />
    </Page>
  );
}
