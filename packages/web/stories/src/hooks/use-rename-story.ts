'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { putStoryName, storyListOptions } from '../queries';

interface UseRenameStoryOptions {
  ownerTag: string;
  storyId: string;
}

/** A new name, and the one it replaces. */
export interface NameChange {
  name: string;
  replaces: string;
}

export interface RenameStoryCommand {
  status: 'idle' | 'pending' | 'failed';
  /** Why the last change was not answered as saved. */
  error: Error | null;
  /** Sends the change once; `onSaved` runs when it is stored and the stories are read again. */
  save: (change: NameChange, onSaved: () => void) => void;
  /** Forgets the last failure. */
  reset: () => void;
}

/** Saves a story's name: one request in flight, never sent again by itself (STW-111). */
export function useRenameStory({
  ownerTag,
  storyId,
}: UseRenameStoryOptions): RenameStoryCommand {
  const client = useQueryClient();
  const sentRef = useRef(false);
  const request = useMutation({
    mutationFn: (change: NameChange, { meta }) =>
      putStoryName(ownerTag, storyId, change, meta?.scope),
    // Also after a lost answer: the name may have been stored.
    onSettled: async () => {
      await client.invalidateQueries({
        queryKey: storyListOptions(ownerTag).queryKey,
      });
      sentRef.current = false;
    },
  });

  return {
    status: STATUS[request.status],
    error: request.error,
    save: (change, onSaved) => {
      if (sentRef.current) {
        return;
      }
      sentRef.current = true;
      request.mutate(change, { onSuccess: onSaved });
    },
    reset: request.reset,
  };
}

const STATUS = {
  idle: 'idle',
  pending: 'pending',
  success: 'idle',
  error: 'failed',
} as const;
