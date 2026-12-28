'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import {
  ActionButton,
  Alert,
  AlertTitle,
  ReadFailure,
} from '@offscreen/design-system';
import { useOnline } from '../hooks/use-online';

interface StartControlProps {
  status: 'idle' | 'pending';
  /** An earlier start is unresolved, or its record cannot be read; the form says which. */
  blocked: boolean;
  /** The most a start would draw is known. */
  ready: boolean;
  /** The read that says it. */
  offer: Pick<UseQueryResult, 'isError' | 'isFetching'> & {
    refetch: () => Promise<unknown>;
  };
}

/** Begin, and why it cannot be pressed yet. No amount is shown (STW-34). */
export function StartControl({
  status,
  blocked,
  ready,
  offer,
}: StartControlProps) {
  const online = useOnline();
  return (
    <div className="space-y-4">
      {!online && (
        <Alert role="alert">
          <AlertTitle>
            {status === 'pending' || blocked
              ? 'There is no connection, so nothing can be sent now.'
              : 'There is no connection. What you wrote stays here. You can begin when the connection is back.'}
          </AlertTitle>
        </Alert>
      )}
      {online &&
        !ready &&
        (offer.isError ? (
          <ReadFailure
            title="A story cannot be started right now."
            onRetry={offer.refetch}
            retrying={offer.isFetching}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            Checking whether a story can be started.
          </p>
        ))}
      <ActionButton
        type="submit"
        status={status}
        pendingLabel="Starting your story."
        // Why a start did not go stands above the button (`start-problems.tsx`).
        failure={null}
        disabled={blocked || !ready || !online}
      >
        Begin
      </ActionButton>
    </div>
  );
}
