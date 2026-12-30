'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import {
  ActionButton,
  Alert,
  AlertTitle,
  FirstRead,
} from '@offscreen/design-system';
import { useOnline } from '../hooks/use-online';
import { offerFailure } from '../refusals';

interface StartControlProps {
  status: 'idle' | 'pending';
  /** An earlier start is unresolved, or its record cannot be read; the form says which. */
  blocked: boolean;
  /** The server has said that a start is offered. */
  ready: boolean;
  /** The id of the message that says why nothing can be started now (STW-142). */
  refusedBy: string | null;
  /** The read that says it. */
  offer: Pick<UseQueryResult, 'isError' | 'isFetching' | 'error'> & {
    refetch: () => Promise<unknown>;
  };
}

/** Begin, and why it cannot be pressed yet. No amount is shown (STW-34). */
export function StartControl({
  status,
  blocked,
  ready,
  refusedBy,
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
      {online && !ready && refusedBy === null && (
        <FirstRead
          failed={offer.isError}
          title={offerFailure(offer.error)}
          onRetry={offer.refetch}
          retrying={offer.isFetching}
        >
          <p className="text-sm text-muted-foreground">
            Checking whether a story can be started.
          </p>
        </FirstRead>
      )}
      <ActionButton
        type="submit"
        status={status}
        pendingLabel="Starting your story."
        // Why a start did not go stands above the button (`start-problems.tsx`).
        failure={null}
        disabled={blocked || !ready || !online}
        aria-describedby={refusedBy ?? undefined}
      >
        Begin
      </ActionButton>
    </div>
  );
}
