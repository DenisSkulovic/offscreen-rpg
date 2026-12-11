import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-xl space-y-4 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p>
        <Link className="text-link underline underline-offset-4" href="/">
          Return home
        </Link>
      </p>
    </main>
  );
}
