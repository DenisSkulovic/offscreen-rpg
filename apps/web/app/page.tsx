import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: { absolute: 'Storyhand' } };

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-xl space-y-4 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-2xl font-semibold">Storyhand</h1>
      <p className="text-muted-foreground">
        Co-create any story you want with a writer.
      </p>
      <p>
        <Link
          className="text-link underline underline-offset-4"
          href="/sign-in"
        >
          Sign in
        </Link>{' '}
        to your account.
      </p>
    </main>
  );
}
