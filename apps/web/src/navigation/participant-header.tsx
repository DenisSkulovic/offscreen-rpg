'use client';
import { askBeforeLeaving } from '@offscreen/design-system';
import type { Place } from './current';
import { HeaderLink } from './header-link';
import { PlaceLink } from './place-link';

const PLACES: readonly Place[] = [
  { label: 'Home', href: '/home' },
  { label: 'My stories', href: '/stories', section: true },
  { label: 'New story', href: '/stories/new' },
  { label: 'Account', href: '/account', section: true },
];

/**
 * WEB-60: the one header of the signed-in participant area. It holds nothing personal, since
 * a layout outlives a change of session, and never names the operator area (WEB-77).
 */
export function ParticipantHeader() {
  return (
    <header className="border-b border-border">
      <nav
        aria-label="Primary"
        className="mx-auto w-full max-w-5xl px-2 sm:px-4"
      >
        <ul className="flex flex-wrap items-center gap-x-2">
          <li className="me-auto">
            <HeaderLink href="/home" onNavigate={askBeforeLeaving}>
              <span className="font-semibold">Storyhand</span>
            </HeaderLink>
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
