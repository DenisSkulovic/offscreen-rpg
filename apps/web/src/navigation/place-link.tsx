'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { currentMark, type Place } from './current';
import { PLACE_LINK } from './place-link.styles';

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
