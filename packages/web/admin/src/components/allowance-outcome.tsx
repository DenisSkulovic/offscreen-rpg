'use client';

import type { UseMutationResult } from '@tanstack/react-query';
import type { AllowanceReceipt } from '@offscreen/admin/schemas';
import { Button } from '@offscreen/design-system';
import type { AllowanceCommand } from '../queries';

/** The one change in flight: `variables` is the frozen command a retry sends unchanged. */
export type AllowanceSave = UseMutationResult<
  AllowanceReceipt,
  Error,
  AllowanceCommand
>;

/* An outcome mounts only when it arrives, after the pending state; focus moves to it there. */
function focusOnArrival(node: HTMLElement | null) {
  node?.focus();
}

/**
 * What became of the frozen command, named by the mode it was sent to. Both live regions stay
 * mounted, so an outcome is announced as a change of their text: saved politely, the rest as alerts.
 */
export function AllowanceOutcome({
  save,
  refusal,
}: {
  save: AllowanceSave;
  refusal: string | undefined;
}) {
  return (
    <>
      <div role="status">
        <SavedOutcome save={save} />
      </div>
      <div role="alert">
        <FailedOutcome save={save} refusal={refusal} />
      </div>
    </>
  );
}

const sentTo = (command: AllowanceCommand) => `the ${command.body.mode} mode`;

function SavedOutcome({ save }: { save: AllowanceSave }) {
  if (!save.isSuccess) {
    return null;
  }
  return (
    <p tabIndex={-1} ref={focusOnArrival}>
      {save.data.status === 'applied' ? 'Saved' : 'Already saved'} to{' '}
      {sentTo(save.variables)} as version {save.data.version}.
    </p>
  );
}

function FailedOutcome({
  save,
  refusal,
}: {
  save: AllowanceSave;
  refusal: string | undefined;
}) {
  if (!save.isError) {
    return null;
  }
  const command = save.variables;
  if (refusal) {
    return (
      <p tabIndex={-1} ref={focusOnArrival}>
        Not saved to {sentTo(command)}: {refusal}
      </p>
    );
  }
  return (
    <div tabIndex={-1} ref={focusOnArrival} className="space-y-2">
      <p>
        Not confirmed: the change to {sentTo(command)} may or may not have been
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
