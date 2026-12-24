'use client';
import { askBeforeLeaving } from '@offscreen/design-system';
import Link from 'next/link';
import type { Place } from './current';
import { PlaceLink } from './place-link';
import { PLACE_LINK } from './place-link.styles';

const PLACES: readonly Place[] = [
  { label: 'Home', href: '/home' },
  { label: 'My stories', href: '/stories', section: true },
  { label: 'New story', href: '/stories/new' },
  { label: 'Account', href: '/account', section: true },
];

/**
 * WEB-60: the one header of the signed-in participant area. It holds nothing personal, since
 * a layout outlives a change of session, and never names the operator area.
 */
export function ParticipantHeader() {
  return (
    <header className="border-b border-border">
      <nav
        aria-label="Primary"
        className="mx-auto w-full max-w-5xl px-2 sm:px-4"
      >
        <ul className="flex flex-wrap items-center gap-x-2">
          <li className="mr-auto">
            <Link
              href="/home"
              onNavigate={askBeforeLeaving}
              className={`${PLACE_LINK} font-semibold`}
            >
              Storyhand
            </Link>
          </li>
          {PLACES.map((place) => (
            <li key={place.href}>
              <PlaceLink place={place} />
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
