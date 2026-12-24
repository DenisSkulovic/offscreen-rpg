'use client';
import { askBeforeLeaving } from '@offscreen/design-system';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { currentMark, type Place } from './current';
import { PLACE_LINK } from './place-link.styles';

/** One header place, marked when the current page is it or lies in it (WEB-61). */
export function PlaceLink({ place }: Readonly<{ place: Place }>) {
  const mark = currentMark(usePathname(), place);
  return (
    <Link
      href={place.href}
      aria-current={mark}
      // The link to this very page leaves nothing (WEB-71).
      onNavigate={(event) => {
        if (mark !== 'page') {
          askBeforeLeaving(event);
        }
      }}
      className={PLACE_LINK}
    >
      {place.label}
    </Link>
  );
}
