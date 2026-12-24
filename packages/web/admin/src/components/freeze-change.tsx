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
} from '@offscreen/design-system';
import {
  useChangeSave,
  type ChangeAvailability,
} from '../hooks/use-change-save';
import { sendFreeze, type FreezeCommand } from '../queries';
import { freezeNotSavedReason } from '../refusals';
import { ChangeOutcome } from './change-outcome';
import { focusField, REASON, TextField } from './text-field';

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
        state={state}
        unfreezeEffect={unfreezeEffect}
        availability={availability}
        onConfirm={handleConfirm}
      />
      {availability === 'stale' && (
        <p className="text-sm text-muted-foreground">{NOT_CURRENT}</p>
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

const NOT_CURRENT = 'The freeze can be changed once its state is read again.';

const actionOn = (state: FreezeState | null) =>
  state?.frozen ? 'Unfreeze' : 'Freeze';

interface FreezeDialogProps {
  /** The state just read. */
  state: FreezeState | null;
  unfreezeEffect: string;
  availability: ChangeAvailability;
  onConfirm: (reason: string) => void;
}

/** The button and the ordinary dialog that asks for the reason. */
function FreezeDialog({ onConfirm, ...props }: FreezeDialogProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            variant="outline"
            pending={props.availability === 'sending'}
            disabled={props.availability !== 'ready'}
          />
        }
      >
        {actionOn(props.state)} spending
      </DialogTrigger>
      <DialogContent>
        <FreezeQuestion
          {...props}
          onConfirm={(reason) => {
            setOpen(false);
            onConfirm(reason);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * Mounted with the dialog, so every opening starts with an empty reason and speaks of the state
 * read then. Once that is no longer the state, it sends nothing and says why (ADW-36).
 */
function FreezeQuestion({
  state,
  unfreezeEffect,
  availability,
  onConfirm,
}: FreezeDialogProps) {
  const [opened] = useState({ state, unfreezeEffect });
  const [reason, setReason] = useState('');
  const [isPressed, setIsPressed] = useState(false);
  const isValid =
    setPlatformFreezeSchema.shape.reason.safeParse(reason).success;
  const action = actionOn(opened.state);
  const isUnfreeze = opened.state?.frozen;
  const isChanged =
    state?.version !== opened.state?.version ||
    (isUnfreeze && unfreezeEffect !== opened.unfreezeEffect);

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isChanged || availability !== 'ready') {
      return;
    }
    if (isValid) {
      onConfirm(reason);
      return;
    }
    setIsPressed(true);
    focusField(event.currentTarget, 'reason');
  };

  return (
    <>
      <DialogTitle>{action} spending</DialogTitle>
      <DialogDescription>
        {isUnfreeze
          ? opened.unfreezeEffect
          : 'No new provider call is authorized until it is unfrozen; one already authorized may still be sent.'}
      </DialogDescription>
      <form noValidate onSubmit={handleSubmit} className="space-y-3">
        <TextField
          {...REASON}
          value={reason}
          invalid={isPressed && !isValid}
          onChange={setReason}
        />
        <div role="status">
          {isChanged && (
            <p>
              What this would do has changed since it was opened. Close this and
              look at the state.
            </p>
          )}
          {!isChanged && availability === 'stale' && <p>{NOT_CURRENT}</p>}
        </div>
        <Button type="submit">{action}</Button>
      </form>
    </>
  );
}
