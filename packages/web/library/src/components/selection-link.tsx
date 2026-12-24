'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { TextLink } from '@offscreen/design-system';
import { showSelection } from '../address';

interface SelectionLinkProps {
  href: string;
  current: boolean;
  children: ReactNode;
}

/**
 * A link to another archive selection. A plain click only changes the address, because the screen
 * already reads everything a selection needs; a navigation would render the page on the server
 * again. Any other click (new tab, new window) is left to the browser.
 */
export function SelectionLink({ href, current, children }: SelectionLinkProps) {
  return (
    <TextLink
      aria-current={current ? 'true' : undefined}
      render={
        <Link
          href={href}
          prefetch={false}
          onNavigate={(event) => {
            event.preventDefault();
            showSelection(href);
          }}
        />
      }
    >
      {current ? (
        <strong className="font-semibold">{children}</strong>
      ) : (
        children
      )}
    </TextLink>
  );
}
