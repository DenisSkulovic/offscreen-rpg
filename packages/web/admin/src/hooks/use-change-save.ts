'use client';

import {
  useMutation,
  type UseMutationResult,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useLeaveWarning } from './use-leave-warning';

/** The one change in flight: `variables` is the frozen command a retry sends unchanged. */
export type ChangeSave<Command> = UseMutationResult<
  { status: 'applied' | 'sameCommand'; version: string },
  Error,
  Command
>;

/**
 * Sends one command and reads the state again once nothing is in doubt. `variables` is the one
 * frozen command; a retry sends it unchanged.
 */
export function useChangeSave<Command>(
  send: (command: Command) => ReturnType<ChangeSave<Command>['mutateAsync']>,
  readKey: QueryKey,
  notSavedReason: (error: unknown) => string | undefined,
) {
  const queryClient = useQueryClient();
  const readAgain = () => queryClient.invalidateQueries({ queryKey: readKey });
  const save = useMutation({
    mutationFn: send,
    onSuccess: readAgain,
    onError: (error) => (notSavedReason(error) ? readAgain() : undefined),
  });
  const refusal = save.isError ? notSavedReason(save.error) : undefined;
  // Pending, or unconfirmed: the change may still have been saved.
  const locked = save.isPending || (save.isError && !refusal);
  useLeaveWarning(locked);
  return { save, refusal, locked };
}
