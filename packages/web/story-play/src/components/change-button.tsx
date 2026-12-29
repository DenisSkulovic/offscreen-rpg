'use client';

import { Button } from '@offscreen/design-system';
import type { ComponentProps, RefObject } from 'react';
import { useFocusHandover } from '../hooks/use-focus-handover';

interface ChangeButtonProps extends Pick<
  ComponentProps<typeof Button>,
  'variant' | 'children' | 'aria-describedby' | 'pending' | 'onClick'
> {
  /** Takes the focus when this control goes away with it. */
  areaRef: RefObject<HTMLElement | null>;
  /** The id of the words that say what it waits for, while it has to (SPW-93). */
  heldBy?: string | undefined;
}

/** One command that starts and costs nothing: a saved change or a kept setup. */
export function ChangeButton({
  areaRef,
  heldBy,
  'aria-describedby': describedBy,
  ...button
}: ChangeButtonProps) {
  const ref = useFocusHandover<HTMLButtonElement>(areaRef);
  const reasons = [heldBy, describedBy].filter(Boolean).join(' ');
  return (
    <Button
      ref={ref}
      size="choice"
      disabled={heldBy !== undefined}
      focusableWhenDisabled={heldBy !== undefined}
      aria-describedby={reasons || undefined}
      {...button}
    />
  );
}
