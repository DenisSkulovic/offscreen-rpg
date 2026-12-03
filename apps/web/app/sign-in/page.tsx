import Link from 'next/link';
import { SignInButton } from '@/src/components/sign-in-button';

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  return (
    <main>
      <h1>Sign in</h1>
      <p>Use your GitHub account to continue.</p>
      {error === 'signin' ? (
        <p role="alert">Sign-in was not completed. You can try again.</p>
      ) : null}
      <SignInButton />
      <p>
        <Link href="/">Back to home</Link>
      </p>
    </main>
  );
}