import type { ReactNode } from 'react';

// Code inside the block stands on the block's own ground.
const PRE_CLASS =
  'overflow-x-auto rounded-md bg-muted p-3 font-mono text-sm *:px-0';

/** A block that may scroll sideways inside its own region, so prose around it never has to (DV-17). */
export function Preformatted({ children }: { children: ReactNode }) {
  return (
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- WCAG 2.1.1: a scrolling region must be reachable by keyboard.
    <pre tabIndex={0} className={PRE_CLASS}>
      {children}
    </pre>
  );
}
