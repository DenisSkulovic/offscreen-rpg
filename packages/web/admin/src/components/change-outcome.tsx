'use client';

import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
} from '@offscreen/design-system';
import type { ChangeState } from '../hooks/use-change-save';

interface ChangeOutcomeProps<Command> {
  change: ChangeState<Command>;
  /** Names what the frozen command was sent to change. */
  target: (command: Command) => string;
  onRetry: (command: Command) => void;
}

/**
 * What became of the frozen command. Both live regions stay mounted, so an outcome is announced
 * as a change of their text: saved politely, the rest as alerts (ADW-24, ADW-27).
 */
export function ChangeOutcome<Command>({
  change,
  target,
  onRetry,
}: ChangeOutcomeProps<Command>) {
  const isRetrying = change.status === 'unconfirmed' && change.isRetrying;
  return (
    <>
      <div role="status">
        {(change.status === 'sending' || isRetrying) && <p>Saving…</p>}
        {change.status === 'saved' && (
          <p tabIndex={-1} ref={focusOnArrival}>
            {change.receipt.status === 'applied' ? 'Saved' : 'Already saved'} to{' '}
            {target(change.command)} as version {change.receipt.version}.
          </p>
        )}
      </div>
      <div role="alert">
        {change.status === 'refused' && (
          <Alert variant="destructive" tabIndex={-1} ref={focusOnArrival}>
            <AlertTitle>
              Not saved to {target(change.command)}: {change.why}
            </AlertTitle>
          </Alert>
        )}
        {change.status === 'unconfirmed' && (
          <Alert
            variant="destructive"
            tabIndex={-1}
            // Set again when a retry ends unclear, which takes the focus again.
            ref={isRetrying ? null : focusOnArrival}
          >
            <AlertTitle>
              Not confirmed: the change to {target(change.command)} may or may
              not have been saved.
            </AlertTitle>
            <AlertDescription>
              Leaving or reloading this page drops this retry.
            </AlertDescription>
            <Button
              variant="outline"
              pending={isRetrying}
              className="mt-2 justify-self-start text-foreground"
              onClick={() => {
                onRetry(change.command);
              }}
            >
              Retry the same change
            </Button>
          </Alert>
        )}
      </div>
    </>
  );
}

/** An outcome is drawn when it arrives; focus moves to it there. */
function focusOnArrival(node: HTMLElement | null) {
  node?.focus();
}
