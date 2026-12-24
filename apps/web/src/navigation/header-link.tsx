import Link from 'next/link';
import type { ComponentProps } from 'react';

/** A link of the header: a 44 px touch target, marked when it is current (WEB-60, WEB-61). */
export function HeaderLink(
  props: Omit<ComponentProps<typeof Link>, 'className'>,
) {
  return (
    <Link
      {...props}
      className="inline-flex min-h-11 items-center px-2 underline-offset-4 hover:underline aria-[current]:font-semibold aria-[current]:underline"
    />
  );
}
