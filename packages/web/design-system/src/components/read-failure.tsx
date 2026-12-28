'use client';

import { type ComponentProps, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from './alert';
import { Button } from './button';

type ReadFailureProps = Omit<ComponentProps<'div'>, 'title' | 'children'> & {
  title: string;
  description?: string;
  /** Reads again. Its rejection is handled here: the failure shows through the read. */
  onRetry?: () => Promise<unknown>;
  retrying?: boolean;
};

/** A read that failed: what could not be shown, and "Try again" (DS-48, DS-70, DS-71). */
function ReadFailure({
  title,
  description,
  onRetry,
  retrying = false,
  ...props
}: ReadFailureProps) {
  // Only a read that a press started is announced: screens also read again on their own.
  const [press, setPress] = useState<'none' | 'asked' | 'running'>('none');
  const [failedAgain, setFailedAgain] = useState(0);
  if (press === 'asked' && retrying) {
    setPress('running');
  }
  if (press === 'running' && !retrying) {
    setPress('none');
    setFailedAgain(failedAgain + 1);
  }
  const alert = (
    <Alert role="alert" variant="destructive" {...props}>
      {/* A new node with the same words is announced again. */}
      <AlertTitle key={failedAgain}>{title}</AlertTitle>
      {description !== undefined && (
        <AlertDescription>{description}</AlertDescription>
      )}
      {onRetry && (
        <Button
          variant="outline"
          className="mt-2 justify-self-start text-foreground"
          pending={retrying}
          onClick={() => {
            setPress('asked');
            onRetry().catch(() => undefined);
          }}
        >
          Try again
        </Button>
      )}
    </Alert>
  );
  if (!onRetry) {
    return alert;
  }
  return (
    <>
      {alert}
      {/*
        No `status` role: a screen looks for that of its own wait.
        In the corner, so that it lengthens no scroller that it escapes.
      */}
      <span aria-live="polite" className="sr-only top-0 left-0">
        {press === 'running' && 'Loading…'}
      </span>
    </>
  );
}

export { ReadFailure };
