import { Card, CardContent, CardHeader } from '@offscreen/design-system';
import Link from 'next/link';
import { SignInButton } from '../components/sign-in-button';

export function SignInScreen({ failed }: Readonly<{ failed: boolean }>) {
  return (
    <main className="mx-auto w-full max-w-md px-4 py-8 sm:px-6 sm:py-12">
      <Card>
        <CardHeader>
          <h1 className="text-2xl font-semibold">Sign in</h1>
          <p className="text-muted-foreground">
            Use your GitHub account to continue.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {failed ? (
            <p role="alert" className="text-destructive">
              Sign-in was not completed. You can try again.
            </p>
          ) : null}
          <SignInButton />
          <p>
            <Link className="text-link underline underline-offset-4" href="/">
              Back to home
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
