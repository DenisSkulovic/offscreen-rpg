import { useEffect, useRef } from 'react';
import { journalEntryId, readEntryNumber } from '../address';

/** The most pages of the journal that are read on the way to one entry (SPW-30). */
const MAX_PAGES_TO_AN_ENTRY = 25;

interface JournalRead {
  /** The pages read so far, newest passage first. */
  data:
    | {
        pages: readonly (
          | { kind: 'page'; items: readonly { number: number }[] }
          | { kind: 'refused' }
        )[];
      }
    | undefined;
  hasNextPage: boolean;
  isFetching: boolean;
  isError: boolean;
  fetchNextPage: () => Promise<unknown>;
}

/** Whether an entry is on a page that can still be read. */
function isStillToCome(data: JournalRead['data'], number: number): boolean {
  const pages = data?.pages ?? [];
  const last = pages.at(-1);
  const oldest = last?.kind === 'page' ? last.items.at(-1)?.number : undefined;
  // Numbers have no gaps, so an entry that is not older than the oldest is never still to come.
  return (
    oldest !== undefined &&
    number < oldest &&
    pages.length < MAX_PAGES_TO_AN_ENTRY
  );
}

/**
 * Takes the journal to the entry that its address names: older pages are read until it is there,
 * and then the page shows it. The browser and the router look for it only when the page arrives,
 * which may be before the entry does. Once the visit's reads are done, the page is left alone.
 */
export function useJournalEntry({
  data,
  hasNextPage,
  isFetching,
  isError,
  fetchNextPage,
}: JournalRead): void {
  const wasMissingRef = useRef(false);
  const isShownRef = useRef(false);
  useEffect(() => {
    const number = readEntryNumber(window.location.hash);
    if (number === null) {
      return;
    }
    const entry = document.getElementById(journalEntryId(number));
    if (!entry) {
      wasMissingRef.current ||= !isShownRef.current;
      return;
    }
    // A page that is no longer at its top was put there by the browser or by the reader.
    const isUntouched = !isShownRef.current && window.scrollY === 0;
    if (wasMissingRef.current || isUntouched) {
      entry.scrollIntoView();
    }
    wasMissingRef.current = false;
    isShownRef.current ||= !isFetching;
  }, [data, isFetching]);
  useEffect(() => {
    const number = readEntryNumber(window.location.hash);
    const mayRead = hasNextPage && !isFetching && !isError;
    if (number !== null && mayRead && isStillToCome(data, number)) {
      // A failure shows through the read.
      fetchNextPage().catch(() => undefined);
    }
  }, [data, hasNextPage, isFetching, isError, fetchNextPage]);
}
