import { useMutation, useQueryClient } from '@tanstack/react-query';
import { postRetry, startStateKey } from './queries';

/** The retry mutation: the start is read again after it, never the retry resent. */
export function useRetryOpening(
  ownerTag: string,
  clientKey: string,
  storyId: string,
) {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (offered: { attemptId: string; maximum: string }) => {
      try {
        await postRetry(ownerTag, storyId, offered.attemptId, offered.maximum);
      } finally {
        // A retry may have committed: the start is read again, never resent.
        await client.invalidateQueries({
          queryKey: startStateKey(ownerTag, clientKey),
        });
      }
    },
  });
}
