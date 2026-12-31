import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { readSignInAddress, SignInScreen } from '@offscreen/authn-web';
import { findClosure, findUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({
  searchParams,
}: PageProps<'/sign-in'>) {
  const { failed, destination } = readSignInAddress(await searchParams);
  // WEB-58: sign-in is a gate; someone already signed in goes on.
  if (await findUser()) {
    redirect(destination);
  }
  // WEB-84: signing in to a closed account leads to restoring it.
  if (await findClosure()) {
    redirect('/restore-account');
  }
  return <SignInScreen failed={failed} destination={destination} />;
}
