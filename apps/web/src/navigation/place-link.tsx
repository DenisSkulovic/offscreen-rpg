'use client';
import { askBeforeLeaving } from '@offscreen/design-system';
import { usePathname } from 'next/navigation';
import { currentMark, type Place } from './current';
import { HeaderLink } from './header-link';

/** One header place, marked when the current page is it or lies in it (WEB-61). */
export function PlaceLink({ place }: { place: Place }) {
  const mark = currentMark(usePathname(), place);
  return (
    <HeaderLink
      href={place.href}
      aria-current={mark}
      // The link to this very page leaves nothing (WEB-72).
      onNavigate={(event) => {
        if (mark !== 'page') {
          askBeforeLeaving(event);
        }
      }}
    >
      {place.label}
    </HeaderLink>
  );
}
