'use client';

import type { ComponentProps } from 'react';
import { Alert, AlertTitle, Button } from '@offscreen/design-system';

interface AccountActionProps {
  status: 'idle' | 'pending' | 'failed';
  label: string;
  /** Announced while pending; the button keeps its name. */
  pendingLabel: string;
  /** What is said once it failed. */
  failure: string;
  variant?: ComponentProps<typeof Button>['variant'];
  onPress: () => void;
}

/** A control that leaves the page once the server agrees: its button, its announced wait and its failure. */
export function AccountAction({
  status,
  label,
  pendingLabel,
  failure,
  variant,
  onPress,
}: AccountActionProps) {
  const isPending = status === 'pending';
  return (
    <div className="space-y-4">
      <span role="status" className="sr-only">
        {isPending && pendingLabel}
      </span>
      <Button
        variant={variant}
        size="touch"
        pending={isPending}
        onClick={onPress}
      >
        {label}
      </Button>
      {status === 'failed' && (
        <Alert role="alert" variant="destructive">
          <AlertTitle>{failure}</AlertTitle>
        </Alert>
      )}
    </div>
  );
}
