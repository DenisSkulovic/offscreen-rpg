'use client';

import type { ComponentProps } from 'react';

import { Alert, AlertDescription, AlertTitle } from './alert';
import { Button } from './button';

type ReadFailureProps = Omit<ComponentProps<'div'>, 'title' | 'children'> & {
  title: string;
  description?: string;
  /** Reads again. Its rejection is handled here: the failure shows through the read. */
  onRetry?: () => Promise<unknown>;
  retrying?: boolean;
};

/** A read that failed: what could not be shown, and "Try again" (DS-48). */
function ReadFailure({
  title,
  description,
  onRetry,
  retrying = false,
  ...props
}: ReadFailureProps) {
  return (
    <Alert role="alert" variant="destructive" {...props}>
      <AlertTitle>{title}</AlertTitle>
      {description !== undefined && (
        <AlertDescription>{description}</AlertDescription>
      )}
      {onRetry && (
        <Button
          variant="outline"
          className="mt-2 justify-self-start text-foreground"
          pending={retrying}
          onClick={() => {
            onRetry().catch(() => undefined);
          }}
        >
          Try again
        </Button>
      )}
    </Alert>
  );
}

export { ReadFailure };
