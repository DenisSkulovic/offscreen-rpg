'use client';

import type { ComponentProps, ReactNode } from 'react';

import { Alert, AlertTitle } from './alert';
import { Button } from './button';

type ActionButtonProps = Omit<
  ComponentProps<typeof Button>,
  'className' | 'pending'
> & {
  status: 'idle' | 'pending' | 'failed';
  /** Announced while pending; the button keeps its name. */
  pendingLabel: string;
  /** Shown once it failed. */
  failure: ReactNode;
};

/** A command's button, with its announced wait and its failure (DS-52). */
function ActionButton({
  status,
  pendingLabel,
  failure,
  size = 'touch',
  ...props
}: ActionButtonProps) {
  const isPending = status === 'pending';
  return (
    <div data-slot="action-button" className="space-y-4">
      <span role="status" className="sr-only">
        {isPending && pendingLabel}
      </span>
      <Button size={size} pending={isPending} {...props} />
      {status === 'failed' && (
        <Alert role="alert" variant="destructive">
          <AlertTitle>{failure}</AlertTitle>
        </Alert>
      )}
    </div>
  );
}

export { ActionButton };
