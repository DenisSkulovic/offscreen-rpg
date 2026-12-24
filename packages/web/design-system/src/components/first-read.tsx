'use client';

import { type ComponentProps, type ReactNode, useState } from 'react';

import { ReadFailure } from './read-failure';

type FirstReadProps = ComponentProps<typeof ReadFailure> & {
  failed: boolean;
  /** Shown until the read fails. */
  children: ReactNode;
};

/**
 * A region with nothing read yet: loading, then the failure (DS-54). The failure stays while the
 * read starts over, so that "Try again" keeps the focus.
 */
function FirstRead({ failed, children, ...failure }: FirstReadProps) {
  const [hasFailed, setHasFailed] = useState(failed);
  if (failed && !hasFailed) {
    setHasFailed(true);
  }
  return hasFailed ? <ReadFailure {...failure} /> : children;
}

export { FirstRead };
