import type { CurrentUser } from '@offscreen/authn/schemas';
import Link from 'next/link';
import { Card, CardContent, CardHeader } from '@offscreen/design-system';
import { SignOutButton } from './components/sign-out-button';

export function AccountScreen({ user }: Readonly<{ user: CurrentUser }>) {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-8 sm:px-6 sm:py-12">
      <Card>
        <CardHeader>
          <h1 className="text-2xl font-semibold">Account</h1>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="min-w-0 [overflow-wrap:anywhere]">
            Signed in as <strong>{user.name}</strong> ({user.email}).
          </p>
          <p>
            <Link className="underline" href="/stories">
              Back to your stories
            </Link>
          </p>
          <SignOutButton />
        </CardContent>
      </Card>
    </main>
  );
}
