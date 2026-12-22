'use client';

import type { UseMutationResult } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Button } from '@offscreen/design-system';

/** The one change in flight: `variables` is the frozen command a retry sends unchanged. */
export type ChangeSave<Command> = UseMutationResult<
  { status: 'applied' | 'sameCommand'; version: string },
  Error,
  Command
>;

/** Leaving the page asks for confirmation while a change is sending or unconfirmed. */
export function useLeaveWarning(locked: boolean) {
  useEffect(() => {
    if (!locked) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
    };
  }, [locked]);
}

/* An outcome mounts only when it arrives, after the pending state; focus moves to it there. */
function focusOnArrival(node: HTMLElement | null) {
  node?.focus();
}

interface OutcomeProps<Command> {
  save: ChangeSave<Command>;
  refusal: string | undefined;
  /** Names what the frozen command was sent to change. */
  target: (command: Command) => string;
}

/**
 * What became of the frozen command. Both live regions stay mounted, so an outcome is announced
 * as a change of their text: saved politely, the rest as alerts.
 */
export function ChangeOutcome<Command>(props: OutcomeProps<Command>) {
  return (
    <>
      <div role="status">
        <SavedOutcome {...props} />
      </div>
      <div role="alert">
        <FailedOutcome {...props} />
      </div>
    </>
  );
}

function SavedOutcome<Command>({ save, target }: OutcomeProps<Command>) {
  if (!save.isSuccess) {
    return null;
  }
  return (
    <p tabIndex={-1} ref={focusOnArrival}>
      {save.data.status === 'applied' ? 'Saved' : 'Already saved'} to{' '}
      {target(save.variables)} as version {save.data.version}.
    </p>
  );
}

function FailedOutcome<Command>({
  save,
  refusal,
  target,
}: OutcomeProps<Command>) {
  if (!save.isError) {
    return null;
  }
  const command = save.variables;
  if (refusal) {
    return (
      <p tabIndex={-1} ref={focusOnArrival}>
        Not saved to {target(command)}: {refusal}
      </p>
    );
  }
  return (
    <div tabIndex={-1} ref={focusOnArrival} className="space-y-2">
      <p>
        Not confirmed: the change to {target(command)} may or may not have been
        saved.
      </p>
      <p className="text-sm">
        Leaving or reloading this page drops this retry. Read the figures again
        before making another change.
      </p>
      <Button
        type="button"
        onClick={() => {
          save.mutate(command);
        }}
      >
        Retry the same change
      </Button>
    </div>
  );
}
