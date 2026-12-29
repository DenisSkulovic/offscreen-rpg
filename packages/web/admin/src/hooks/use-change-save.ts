'use client';

import {
  useMutation,
  type UseMutationResult,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useLeaveWarning } from '@offscreen/design-system';
import { speaksOfOneSending } from '../refusals';

const LEAVE_WARNING =
  'A change is not confirmed yet. Leaving this page drops its retry. Leave anyway?';

interface ChangeReceipt {
  status: 'applied' | 'sameCommand';
  version: string;
}

/** What the server said to the one change, known before anything is read again. */
type Answer<Command> = { command: Command } & (
  { receipt: ChangeReceipt } | { error: unknown }
);

/** What became of the one change; `command` is the frozen one, which a retry sends unchanged. */
export type ChangeState<Command> =
  | { status: 'idle' | 'sending' }
  | { status: 'saved'; command: Command; receipt: ChangeReceipt }
  | { status: 'refused'; command: Command; why: string }
  | {
      status: 'unconfirmed';
      command: Command;
      isRetrying: boolean;
      /** What it was about is still being read again: a retry waits for that. */
      isReading?: boolean;
    };

/**
 * Whether a new change may start: not while one is in doubt, nor from a state that is `stale`.
 * `sending` lasts until what was changed is read again, also after the outcome shows.
 */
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

/** Sends one limit or freeze change and reads again what it changed (ADW-17, ADW-19 to ADW-23, ADW-55 to ADW-57, ADW-73, ADW-86). */
export function useChangeSave<Command>({
  request,
  readKey,
  current,
  notSavedReason,
}: ChangeSaveOptions<Command>): ChangeSave<Command> {
  const client = useQueryClient();
  const sentRef = useRef(false);
  const [isRetry, setIsRetry] = useState(false);
  const [answer, setAnswer] = useState<Answer<Command>>();
  const save = useMutation({
    mutationFn: (command: Command, { meta }) => request(command, meta?.scope),
    // Both run before `onSettled`, so the outcome shows while the read after it still runs.
    onSuccess: (receipt, command) => {
      setAnswer({ command, receipt });
    },
    onError: (error, command) => {
      setAnswer({ command, error });
    },
    // Also without a clear answer: the change may have been saved.
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: readKey });
      sentRef.current = false;
    },
  });
  const change = changeState(save, answer, isRetry, notSavedReason);
  const availability = availabilityAfter(change, save.isPending, current);
  const isLocked =
    change.status === 'sending' || change.status === 'unconfirmed';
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
        setAnswer(undefined);
        save.mutate(command);
      }
    },
  };
}

function changeState<Command>(
  save: UseMutationResult<ChangeReceipt, Error, Command>,
  answer: Answer<Command> | undefined,
  isRetry: boolean,
  notSavedReason: ChangeSaveOptions<Command>['notSavedReason'],
): ChangeState<Command> {
  if (answer) {
    return answeredState(answer, save.isPending, (error) =>
      isRetry && speaksOfOneSending(error) ? undefined : notSavedReason(error),
    );
  }
  if (!save.isPending) {
    return { status: 'idle' };
  }
  return isRetry
    ? { status: 'unconfirmed', command: save.variables, isRetrying: true }
    : { status: 'sending' };
}

function answeredState<Command>(
  answer: Answer<Command>,
  isReading: boolean,
  notSavedReason: ChangeSaveOptions<Command>['notSavedReason'],
): ChangeState<Command> {
  const { command } = answer;
  if ('receipt' in answer) {
    return { status: 'saved', command, receipt: answer.receipt };
  }
  const why = notSavedReason(answer.error);
  return why === undefined
    ? { status: 'unconfirmed', command, isRetrying: false, isReading }
    : { status: 'refused', command, why };
}

function availabilityAfter(
  { status }: ChangeState<unknown>,
  isPending: boolean,
  current: boolean,
): ChangeAvailability {
  if (status === 'unconfirmed') {
    return status;
  }
  if (isPending) {
    return 'sending';
  }
  return current ? 'ready' : 'stale';
}
