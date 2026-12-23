import type { MouseEvent, ReactNode } from 'react';
import { showSelection } from '../address';
import { TEXT_LINK } from './text-link.styles';

function isPlainClick(event: MouseEvent) {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/**
 * A real link to another archive selection. A plain click only changes the address, because the
 * screen already reads everything a selection needs; Next's `Link` would render the page on the
 * server again. Any other click (new tab, new window) is left to the browser.
 */
export function SelectionLink({
  href,
  isCurrent = false,
  children,
}: Readonly<{ href: string; isCurrent?: boolean; children: ReactNode }>) {
  return (
    <a
      href={href}
      aria-current={isCurrent ? 'true' : undefined}
      className={`${TEXT_LINK} aria-[current=true]:font-semibold`}
      onClick={(event) => {
        if (isPlainClick(event)) {
          event.preventDefault();
          showSelection(href);
        }
      }}
    >
      {children}
    </a>
  );
}
