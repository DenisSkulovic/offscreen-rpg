'use client';

import { Button } from '@offscreen/design-system';
import type { ComponentProps, RefObject } from 'react';
import type { Command } from '../hooks/use-command';
import { useFocusHandover } from '../hooks/use-focus-handover';
import type { CommandBody } from '../queries';

interface CommandButtonProps extends Pick<
  ComponentProps<typeof Button>,
  'variant' | 'children' | 'aria-describedby'
> {
  command: Command;
  body: CommandBody;
  /** Takes the focus when this control goes away with it. */
  areaRef: RefObject<HTMLElement | null>;
  /** The id of the words that say what it waits for, while it has to (SPW-93). */
  heldBy?: string | undefined;
}

/** One paid command of the story: pressed, it says so and keeps the focus until it goes. */
export function CommandButton({
  command,
  body,
  areaRef,
  heldBy,
  'aria-describedby': describedBy,
  ...button
}: CommandButtonProps) {
  const ref = useFocusHandover<HTMLButtonElement>(areaRef);
  const isPressed = command.pressed?.kind === body.kind;
  const isHeld = heldBy !== undefined;
  const reasons = [heldBy, describedBy].filter(Boolean).join(' ');
  return (
    <Button
      ref={ref}
      size="choice"
      pending={command.status === 'sending' && isPressed}
      focusableWhenDisabled={isPressed || isHeld}
      disabled={isHeld || command.status !== 'idle'}
      aria-describedby={reasons || undefined}
      onClick={() => {
        command.send(body);
      }}
      {...button}
    />
  );
}
