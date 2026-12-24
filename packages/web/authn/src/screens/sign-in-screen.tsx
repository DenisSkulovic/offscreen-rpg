import Link from 'next/link';
import {
  Alert,
  AlertTitle,
  Page,
  PageHeader,
  TextLink,
} from '@offscreen/design-system';
import type { SignInAddress } from '../address';
import { SignInButton } from '../components/sign-in-button';

export function SignInScreen({ failed, destination }: SignInAddress) {
  return (
    <Page width="form">
      <PageHeader
        title="Sign in"
        description="Use your GitHub account to continue."
      />
      {failed && (
        <Alert role="alert" variant="destructive">
          <AlertTitle>Sign-in was not completed. You can try again.</AlertTitle>
        </Alert>
      )}
      <SignInButton destination={destination} />
      <p>
        <TextLink render={<Link href="/" />}>Back to home</TextLink>
      </p>
    </Page>
  );
}
