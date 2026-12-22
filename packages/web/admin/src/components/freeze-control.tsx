'use client';

import {
  useMutation,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import {
  setPlatformFreezeSchema,
  type FreezeState,
} from '@offscreen/admin/schemas';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
} from '@offscreen/design-system';
import {
  freezeNotSavedReason,
  sendFreeze,
  type FreezeCommand,
} from '../queries';
import { ChangeOutcome, useLeaveWarning } from './change-outcome';
import { LocalTime } from './local-time';

/** Whether spending is frozen, and the last change that said so. */
export function FreezeSummary({
  subject,
  state,
}: {
  subject: 'This account' | 'The whole platform';
  state: FreezeState | null;
}) {
  return (
    <div>
      <p>{`${subject} is ${state?.frozen ? 'frozen' : 'not frozen'}.`}</p>
      <p className="text-sm break-words text-muted-foreground">
        {state ? (
          <>
            Last change: {state.frozen ? 'frozen' : 'unfrozen'} by{' '}
            {state.operatorId} on <LocalTime iso={state.changedAt} />:{' '}
            {state.reason}
          </>
        ) : (
          'No freeze was ever recorded.'
        )}
      </p>
    </div>
  );
}

export interface FreezeChangeProps {
  ownerTag: string;
  /** Whose account is frozen; null freezes the platform. */
  userId: string | null;
  /** That account; null for the platform. */
  accountId: string | null;
  /** The state just read, which the change replaces. */
  state: FreezeState | null;
  /** The read that shows that state, read again once nothing is in doubt. */
  readKey: QueryKey;
  /** False while a read is running or has failed: no new change may start then. */
  stateIsCurrent: boolean;
}

/** The one button, its dialog and what became of the change. */
export function FreezeChange({
  ownerTag,
  userId,
  accountId,
  state,
  readKey,
  stateIsCurrent,
}: FreezeChangeProps) {
  const queryClient = useQueryClient();
  const readAgain = () => queryClient.invalidateQueries({ queryKey: readKey });
  const save = useMutation({
    mutationFn: (command: FreezeCommand) =>
      sendFreeze(ownerTag, userId, command),
    // Never queued while offline and sent later by itself.
    networkMode: 'always',
    retry: false,
    onSuccess: readAgain,
    onError: (error) => (freezeNotSavedReason(error) ? readAgain() : undefined),
  });
  const [open, setOpen] = useState(false);
  const refusal = save.isError ? freezeNotSavedReason(save.error) : undefined;
  const locked = save.isPending || (save.isError && !refusal);
  useLeaveWarning(locked);
  const action = state?.frozen ? 'Unfreeze' : 'Freeze';

  const confirm = (reason: string) => {
    const change = {
      frozen: !state?.frozen,
      expectedVersion: state?.version ?? null,
      reason,
    };
    setOpen(false);
    save.mutate({
      commandId: crypto.randomUUID(),
      body: accountId === null ? change : { accountId, ...change },
    });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger
          render={
            <Button
              type="button"
              variant="outline"
              disabled={locked || !stateIsCurrent}
            />
          }
        >
          {action} spending
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>{action} spending</DialogTitle>
          <DialogDescription>
            {state?.frozen
              ? 'New provider calls are allowed again, within the allowance.'
              : 'No new provider call is authorized until it is unfrozen; one already authorized may still be sent.'}
          </DialogDescription>
          <ReasonForm action={action} onConfirm={confirm} />
        </DialogContent>
      </Dialog>
      <ChangeOutcome
        save={save}
        refusal={refusal}
        target={() =>
          accountId === null ? 'the platform’s freeze' : 'this account’s freeze'
        }
      />
    </>
  );
}

/** Mounted with the dialog, so every opening starts with an empty reason. */
function ReasonForm({
  action,
  onConfirm,
}: {
  action: 'Freeze' | 'Unfreeze';
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const ready = setPlatformFreezeSchema.shape.reason.safeParse(reason).success;
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (ready) {
      onConfirm(reason);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor="freeze-reason">Reason</Label>
        <Input
          id="freeze-reason"
          autoComplete="off"
          required
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
          }}
        />
      </div>
      <Button type="submit" disabled={!ready}>
        {action}
      </Button>
    </form>
  );
}
