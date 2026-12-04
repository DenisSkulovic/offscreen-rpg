import Link from 'next/link';
import { SignInButton } from './components/sign-in-button';

export function SignInScreen({ failed }: Readonly<{ failed: boolean }>) {
  return (
    <main>
      <h1>Sign in</h1>
      <p>Use your GitHub account to continue.</p>
      {failed ? (
        <p role="alert">Sign-in was not completed. You can try again.</p>
      ) : null}
      <SignInButton />
      <p>
        <Link href="/">Back to home</Link>
      </p>
    </main>
  );
}
