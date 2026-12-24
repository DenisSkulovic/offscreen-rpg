'use client';

import type { QueryKey } from '@tanstack/react-query';
import { useRef, useState, type SubmitEvent } from 'react';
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
} from '@offscreen/design-system';
import {
  useChangeSave,
  type ChangeAvailability,
} from '../hooks/use-change-save';
import { sendFreeze, type FreezeCommand } from '../queries';
import { freezeNotSavedReason } from '../refusals';
import { ChangeOutcome } from './change-outcome';
import { ReasonField } from './reason-field';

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
  /** The read that shows that state, made again after a change. */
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
    request: (command, signal) => sendFreeze(ownerTag, userId, command, signal),
    readKey,
    current,
    notSavedReason: freezeNotSavedReason,
  });
  const action = state?.frozen ? 'Unfreeze' : 'Freeze';

  const handleConfirm = (reason: string) => {
    const body = {
      frozen: !state?.frozen,
      expectedVersion: state?.version ?? null,
      reason,
    };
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
        availability={availability}
        onConfirm={handleConfirm}
      />
      {availability === 'stale' && (
        <p className="text-sm text-muted-foreground">
          The freeze can be changed once its state is read again.
        </p>
      )}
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

interface FreezeDialogProps {
  action: 'Freeze' | 'Unfreeze';
  effect: string;
  availability: ChangeAvailability;
  onConfirm: (reason: string) => void;
}

/** The button and the ordinary dialog that asks for the reason. */
function FreezeDialog({
  action,
  effect,
  availability,
  onConfirm,
}: FreezeDialogProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            variant="outline"
            pending={availability === 'sending'}
            disabled={availability !== 'ready'}
          />
        }
      >
        {action} spending
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{action} spending</DialogTitle>
        <DialogDescription>{effect}</DialogDescription>
        <ReasonForm
          action={action}
          onConfirm={(reason) => {
            setOpen(false);
            onConfirm(reason);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

interface ReasonFormProps {
  action: 'Freeze' | 'Unfreeze';
  onConfirm: (reason: string) => void;
}

/** Mounted with the dialog, so every opening starts with an empty reason. */
function ReasonForm({ action, onConfirm }: ReasonFormProps) {
  const [reason, setReason] = useState('');
  const [isPressed, setIsPressed] = useState(false);
  const reasonRef = useRef<HTMLInputElement>(null);
  const isValid =
    setPlatformFreezeSchema.shape.reason.safeParse(reason).success;

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isValid) {
      onConfirm(reason);
      return;
    }
    setIsPressed(true);
    reasonRef.current?.focus();
  };

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-3">
      <ReasonField
        ref={reasonRef}
        value={reason}
        invalid={isPressed && !isValid}
        disabled={false}
        onChange={setReason}
      />
      <Button type="submit">{action}</Button>
    </form>
  );
}
