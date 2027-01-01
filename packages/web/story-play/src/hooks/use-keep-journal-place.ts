import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { keepJournalPlace } from '../queries';

/**
 * Says where the reader's place in the journal is: at a past passage, or, with null, in the journal
 * itself. While the passage is not there yet, it stays as it was (SPW-66).
 */
export function useKeepJournalPlace(
  ownerTag: string,
  storyId: string,
  passage: number | null | undefined,
): void {
  const client = useQueryClient();
  useEffect(() => {
    if (passage !== undefined) {
      keepJournalPlace(client, ownerTag, storyId, passage);
    }
  }, [client, ownerTag, storyId, passage]);
}
