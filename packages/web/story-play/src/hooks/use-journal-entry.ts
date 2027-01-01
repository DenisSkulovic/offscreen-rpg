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
  /** Where the page stood when the entry was first found not to be there. */
  const missedAtRef = useRef<number>(null);
  const isShownRef = useRef(false);
  useEffect(() => {
    const number = readEntryNumber(window.location.hash);
    if (number === null) {
      return;
    }
    const entry = document.getElementById(journalEntryId(number));
    if (!entry) {
      if (!isShownRef.current) {
        missedAtRef.current ??= window.scrollY;
      }
      return;
    }
    // The page goes to the entry unless the reader has moved it meanwhile: from where it stood
    // without the entry, or from its top. One frame later, so that the position which the browser
    // restores on its Back counts as a move.
    const frame = requestAnimationFrame(() => {
      const isUnmoved = window.scrollY === (missedAtRef.current ?? 0);
      if (!isShownRef.current && isUnmoved) {
        entry.scrollIntoView();
      }
      missedAtRef.current = null;
      isShownRef.current ||= !isFetching;
    });
    return () => {
      cancelAnimationFrame(frame);
    };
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
