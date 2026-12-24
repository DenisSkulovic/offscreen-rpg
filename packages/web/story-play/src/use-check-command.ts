'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { storyViewOptions } from './queries';
import { clearCommandRecord, type CommandRecord } from './command-record';
import { resolvedBy } from './command-resolution';
import type { NoticeCode } from './refusals';

export function useCheckCommand({
  storyId,
  ownerTag,
  recordKey,
}: {
  storyId: string;
  ownerTag: string;
  recordKey: string;
}) {
  const client = useQueryClient();
  return useMutation({
    // A check is the player's click, never a reconnect replay.
    networkMode: 'always',
    retry: false,
    mutationFn: async (pending: CommandRecord): Promise<NoticeCode | null> => {
      const options = storyViewOptions(ownerTag, storyId);
      // A story read issued now, never one already under way.
      await client.cancelQueries({ queryKey: options.queryKey });
      const read = await client.query({ ...options, staleTime: 0 });
      if (resolvedBy(read, pending)) {
        clearCommandRecord(recordKey);
        return null;
      }
      return 'stillUnknown';
    },
  });
}
