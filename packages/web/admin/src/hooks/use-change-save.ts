'use client';

import {
  useMutation,
  type UseMutationResult,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useLeaveWarning } from '@offscreen/design-system';

const LEAVE_WARNING =
  'A change is not confirmed yet. Leaving this page drops its retry. Leave anyway?';

interface ChangeReceipt {
  status: 'applied' | 'sameCommand';
  version: string;
}

/** What became of the one change; `command` is the frozen one, which a retry sends unchanged. */
export type ChangeState<Command> =
  | { status: 'idle' | 'sending' }
  | { status: 'saved'; command: Command; receipt: ChangeReceipt }
  | { status: 'refused'; command: Command; why: string }
  | { status: 'unconfirmed'; command: Command; isRetrying: boolean };

/** Whether a new change may start: not while one is in doubt, nor from a state that is `stale`. */
export type ChangeAvailability = 'ready' | 'stale' | 'sending' | 'unconfirmed';

export interface ChangeSave<Command> {
  change: ChangeState<Command>;
  availability: ChangeAvailability;
  /** The change is in doubt: what it was made from cannot be edited. */
  isLocked: boolean;
  send: (command: Command) => void;
}

interface ChangeSaveOptions<Command> {
  request: (
    command: Command,
    /** Aborted when the session scope ends. */
    signal?: AbortSignal,
  ) => Promise<ChangeReceipt>;
  /** The read that shows what is changed. */
  readKey: QueryKey;
  /** False while that read is running or has failed. */
  current: boolean;
  /** Why the server certainly saved nothing; undefined when the change may have been saved. */
  notSavedReason: (error: unknown) => string | undefined;
}

/** Sends one limit or freeze change and reads again what it changed (ADW-17, ADW-19 to ADW-23, ADW-55, ADW-57, ADW-73). */
export function useChangeSave<Command>({
  request,
  readKey,
  current,
  notSavedReason,
}: ChangeSaveOptions<Command>): ChangeSave<Command> {
  const client = useQueryClient();
  const sentRef = useRef(false);
  const [isRetry, setIsRetry] = useState(false);
  const save = useMutation({
    mutationFn: (command: Command, { meta }) => request(command, meta?.scope),
    // Also without a clear answer: the change may have been saved.
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: readKey });
      sentRef.current = false;
    },
  });
  const change: ChangeState<Command> =
    save.isPending && isRetry
      ? { status: 'unconfirmed', command: save.variables, isRetrying: true }
      : changeState(save, notSavedReason);
  const availability = availabilityAfter(change, current);
  const isLocked = availability === 'sending' || availability === 'unconfirmed';
  useLeaveWarning(isLocked ? LEAVE_WARNING : null);
  return {
    change,
    availability,
    isLocked,
    send: (command) => {
      // The state alone lets a second press in the same turn through.
      if (!sentRef.current) {
        sentRef.current = true;
        setIsRetry(change.status === 'unconfirmed');
        save.mutate(command);
      }
    },
  };
}

function changeState<Command>(
  save: UseMutationResult<ChangeReceipt, Error, Command>,
  notSavedReason: ChangeSaveOptions<Command>['notSavedReason'],
): ChangeState<Command> {
  if (save.isPending) {
    return { status: 'sending' };
  }
  if (save.isSuccess) {
    return { status: 'saved', command: save.variables, receipt: save.data };
  }
  if (save.isError) {
    const command = save.variables;
    const why = notSavedReason(save.error);
    return why === undefined
      ? { status: 'unconfirmed', command, isRetrying: false }
      : { status: 'refused', command, why };
  }
  return { status: 'idle' };
}

function availabilityAfter(
  { status }: ChangeState<unknown>,
  current: boolean,
): ChangeAvailability {
  if (status === 'sending' || status === 'unconfirmed') {
    return status;
  }
  return current ? 'ready' : 'stale';
}
