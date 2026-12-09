import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-xl space-y-4 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-2xl font-semibold">Offscreen RPG</h1>
      <p className="text-muted-foreground">
        Interactive stories and role-playing adventures.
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
