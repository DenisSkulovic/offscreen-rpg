import { queryOptions, skipToken, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { keep } from '../queries';

/** The past passage read last (SPW-66); nothing reads this from the server. */
export const journalPlaceOptions = (ownerTag: string, storyId: string) =>
  queryOptions<number | null>({
    queryKey: ['story-play', ownerTag, 'place', storyId],
    queryFn: skipToken,
    gcTime: Infinity,
  });

/**
 * Makes a past passage that is read the reader's place in the journal. While the passage is not
 * there yet, the place stays as it was (SPW-66).
 */
export function useKeepJournalPlace(
  ownerTag: string,
  storyId: string,
  passage: number | undefined,
): void {
  const client = useQueryClient();
  useEffect(() => {
    if (passage !== undefined) {
      keep(client, journalPlaceOptions(ownerTag, storyId).queryKey, passage);
    }
  }, [client, ownerTag, storyId, passage]);
}
