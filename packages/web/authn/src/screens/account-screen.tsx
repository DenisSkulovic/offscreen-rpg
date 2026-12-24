import Link from 'next/link';
import type { CurrentUser } from '@offscreen/authn/schemas';
import { Page, PageHeader, TextLink } from '@offscreen/design-system';
import { SignOutButton } from '../components/sign-out-button';

export function AccountScreen({ user }: { user: CurrentUser }) {
  return (
    <Page width="form">
      <PageHeader title="Account" />
      <p className="wrap-anywhere">
        Signed in as <strong dir="auto">{user.name}</strong> ({user.email}).
      </p>
      <p>
        <TextLink render={<Link href="/account/billing" />}>
          Membership
        </TextLink>
      </p>
      <SignOutButton />
    </Page>
  );
}
