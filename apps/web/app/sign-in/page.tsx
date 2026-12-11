import type { Metadata } from 'next';
import { SignInScreen } from '@offscreen/authn-web';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return <SignInScreen failed={error === 'signin'} />;
}
