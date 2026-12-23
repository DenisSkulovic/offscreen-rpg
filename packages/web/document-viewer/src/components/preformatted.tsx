import type { ReactNode } from 'react';

const PRE_CLASS = 'overflow-x-auto rounded-md bg-muted p-3 font-mono text-sm';

/** A block that may scroll sideways inside its own region, so prose around it never has to (DV-8). */
export function Preformatted({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- WCAG 2.1.1: a scrolling region must be reachable by keyboard.
    <pre tabIndex={0} className={PRE_CLASS}>
      {children}
    </pre>
  );
}
