import type { Metadata } from 'next';
import Link from 'next/link';
import { findUser } from '@/src/server/session';

export const metadata: Metadata = { title: { absolute: 'Storyhand' } };

export default async function HomePage() {
  // WEB-59: the entrance follows the session; the page never redirects.
  const user = await findUser();
  return (
    <main className="mx-auto w-full max-w-xl space-y-4 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-2xl font-semibold">Storyhand</h1>
      <p className="text-muted-foreground">
        Co-create any story you want with a writer.
      </p>
      <p>
        {user ? (
          <Link className="text-link underline underline-offset-4" href="/home">
            Your stories
          </Link>
        ) : (
          <>
            <Link
              className="text-link underline underline-offset-4"
              href="/sign-in"
            >
              Sign in
            </Link>{' '}
            to your account.
          </>
        )}
      </p>
    </main>
  );
}
