'use client';

import {
  useMutation,
  type UseMutationResult,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useLeaveWarning } from './use-leave-warning';

interface ChangeReceipt {
  status: 'applied' | 'sameCommand';
  version: string;
}

/** What became of the one change; `command` is the frozen one, which a retry sends unchanged. */
export type ChangeState<Command> =
  | { status: 'idle' | 'sending' }
  | { status: 'saved'; command: Command; receipt: ChangeReceipt }
  | { status: 'refused'; command: Command; why: string }
  | { status: 'unconfirmed'; command: Command };

/** Whether a new change may start: not while one is in doubt, nor from a state that is `stale`. */
export type ChangeAvailability = 'ready' | 'stale' | 'sending' | 'unconfirmed';

export interface ChangeSave<Command> {
  change: ChangeState<Command>;
  availability: ChangeAvailability;
  send: (command: Command) => void;
}

interface ChangeSaveOptions<Command> {
  request: (command: Command) => Promise<ChangeReceipt>;
  /** The read that shows what is changed. */
  readKey: QueryKey;
  /** False while that read is running or has failed. */
  current: boolean;
  /** Why the server certainly saved nothing; undefined when the change may have been saved. */
  notSavedReason: (error: unknown) => string | undefined;
}

/** Sends one limit or freeze change and reads again what it changed (ADW-17 to ADW-23, ADW-28). */
export function useChangeSave<Command>({
  request,
  readKey,
  current,
  notSavedReason,
}: ChangeSaveOptions<Command>): ChangeSave<Command> {
  const client = useQueryClient();
  const readAgain = () => client.invalidateQueries({ queryKey: readKey });
  const save = useMutation({
    mutationFn: request,
    onSuccess: readAgain,
    onError: (error) => (notSavedReason(error) ? readAgain() : undefined),
  });
  const change = changeState(save, notSavedReason);
  const availability = availabilityAfter(change, current);
  useLeaveWarning(availability === 'sending' || availability === 'unconfirmed');
  return { change, availability, send: save.mutate };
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
      ? { status: 'unconfirmed', command }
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
