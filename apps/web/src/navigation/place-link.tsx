'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { currentMark, type Place } from './current';

export const PLACE_LINK =
  'inline-flex min-h-11 items-center px-2 underline-offset-4 hover:underline aria-[current]:font-semibold aria-[current]:underline';

/** One header place, marked when the current page is it or lies in it (WEB-61). */
export function PlaceLink({ place }: Readonly<{ place: Place }>) {
  return (
    <Link
      href={place.href}
      aria-current={currentMark(usePathname(), place)}
      className={PLACE_LINK}
    >
      {place.label}
    </Link>
  );
}
