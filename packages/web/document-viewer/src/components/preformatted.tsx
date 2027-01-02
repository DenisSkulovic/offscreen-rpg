import type { ReactNode } from 'react';

// Lines wrap: a line that ran out of a scrolling box to the left could not be reached (DV-17). Code
// inside the block stands on the block's own ground.
const PRE_CLASS =
  'rounded-md bg-muted p-3 font-mono text-sm whitespace-pre-wrap [&>code]:px-0';

/** The block for code and plain text. */
export function Preformatted({
  children,
  dir,
}: {
  children: ReactNode;
  dir?: 'auto';
}) {
  return (
    <pre dir={dir} className={PRE_CLASS}>
      {children}
    </pre>
  );
}
