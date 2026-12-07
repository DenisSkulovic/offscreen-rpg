import type { ReactNode } from 'react';
import Link from 'next/link';
import { TEXT_LINK } from './link-styles';

/** The shared frame of Home and My Stories. New story is offered in every state. */
export function StoriesPage({
  title,
  children,
}: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <Link className={TEXT_LINK} href="/stories/new">
          New story
        </Link>
      </header>
      {children}
    </main>
  );
}
