import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SignInScreen, returnDestination } from '@offscreen/authn-web';
import { findUser } from '@/src/server/session';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; returnTo?: string }>;
}) {
  const { error, returnTo } = await searchParams;
  // WEB-58: sign-in is a gate; someone already signed in goes on.
  if (await findUser()) {
    redirect(returnDestination(returnTo) ?? '/home');
  }
  return <SignInScreen failed={error === 'signin'} />;
}
