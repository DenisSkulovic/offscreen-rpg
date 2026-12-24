'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { storyViewOptions } from '../queries';
import {
  clearCommandRecord,
  type CommandRecord,
  commandRecordKey,
} from '../command-record';
import { resolvedBy } from '../command-resolution';
import type { NoticeCode } from '../refusals';

/** The participant's check of an unconfirmed command: one new story read, never a resend (SPW-12). */
export function useCheckCommand({
  storyId,
  ownerTag,
}: {
  storyId: string;
  ownerTag: string;
}) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (pending: CommandRecord): Promise<NoticeCode | null> => {
      const options = storyViewOptions(ownerTag, storyId);
      // A story read issued now, never one already under way.
      await client.cancelQueries({ queryKey: options.queryKey });
      const read = await client.query({ ...options, staleTime: 0 });
      if (resolvedBy(read, pending)) {
        clearCommandRecord(commandRecordKey(ownerTag, storyId));
        return null;
      }
      return 'stillUnknown';
    },
  });
}
