/** A participant place in the header; a section also covers the pages below it (WEB-61). */
export interface Place {
  readonly label: string;
  readonly href: string;
  readonly section?: boolean;
}

/** Below `/stories`, but a place of its own. */
const OWN_PLACES = ['/stories/new'];

/** `page` for the place's own page, `true` for a page inside its section, else nothing. */
export function currentMark(
  pathname: string,
  place: Place,
): 'page' | 'true' | undefined {
  if (pathname === place.href) {
    return 'page';
  }
  const inside =
    place.section === true &&
    pathname.startsWith(`${place.href}/`) &&
    !OWN_PLACES.some(
      (own) => pathname === own || pathname.startsWith(`${own}/`),
    );
  return inside ? 'true' : undefined;
}
