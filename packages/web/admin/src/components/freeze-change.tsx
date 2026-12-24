'use client';

import type { QueryKey } from '@tanstack/react-query';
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
  Field,
  FieldLabel,
  Input,
} from '@offscreen/design-system';
import { sendFreeze, type FreezeCommand } from '../queries';
import { freezeNotSavedReason } from '../refusals';
import { useChangeSave } from '../hooks/use-change-save';
import { ChangeOutcome } from './change-outcome';

export interface FreezeChangeProps {
  ownerTag: string;
  /** Whose account is frozen; null freezes the platform. */
  userId: string | null;
  /** That account; null for the platform. */
  accountId: string | null;
  /** The state just read, which the change replaces. */
  state: FreezeState | null;
  /** What an unfreeze does, given what else may still be frozen. */
  unfreezeEffect: string;
  /** The read that shows that state, read again once nothing is in doubt. */
  readKey: QueryKey;
  /** False while a read is running or has failed: no new change may start then. */
  current: boolean;
}

/** The one button, its dialog and what became of the change. */
export function FreezeChange({
  ownerTag,
  userId,
  accountId,
  state,
  unfreezeEffect,
  readKey,
  current,
}: FreezeChangeProps) {
  const { change, availability, send } = useChangeSave<FreezeCommand>({
    request: (command) => sendFreeze(ownerTag, userId, command),
    readKey,
    current,
    notSavedReason: freezeNotSavedReason,
  });
  const [open, setOpen] = useState(false);
  const action = state?.frozen ? 'Unfreeze' : 'Freeze';

  const confirm = (reason: string) => {
    const body = {
      frozen: !state?.frozen,
      expectedVersion: state?.version ?? null,
      reason,
    };
    setOpen(false);
    send({
      commandId: crypto.randomUUID(),
      body: accountId === null ? body : { accountId, ...body },
    });
  };

  return (
    <>
      <FreezeDialog
        action={action}
        effect={
          state?.frozen
            ? unfreezeEffect
            : 'No new provider call is authorized until it is unfrozen; one already authorized may still be sent.'
        }
        disabled={availability !== 'ready'}
        open={open}
        onOpenChange={setOpen}
        onConfirm={confirm}
      />
      <ChangeOutcome
        change={change}
        target={() =>
          accountId === null ? 'the platform’s freeze' : 'this account’s freeze'
        }
        onRetry={send}
      />
    </>
  );
}

/** The button and the ordinary dialog that asks for the reason. */
function FreezeDialog({
  action,
  effect,
  disabled,
  open,
  onOpenChange,
  onConfirm,
}: {
  action: 'Freeze' | 'Unfreeze';
  effect: string;
  disabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" disabled={disabled} />}>
        {action} spending
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{action} spending</DialogTitle>
        <DialogDescription>{effect}</DialogDescription>
        <ReasonForm action={action} onConfirm={onConfirm} />
      </DialogContent>
    </Dialog>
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
      <Field>
        <FieldLabel>Reason</FieldLabel>
        <Input
          autoComplete="off"
          required
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
          }}
        />
      </Field>
      <Button type="submit" disabled={!ready}>
        {action}
      </Button>
    </form>
  );
}
