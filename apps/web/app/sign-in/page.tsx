import { SignInScreen } from '@offscreen/authn-web';

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return <SignInScreen failed={error === 'signin'} />;
}
