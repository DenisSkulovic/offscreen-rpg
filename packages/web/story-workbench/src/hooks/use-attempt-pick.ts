'use client';

import { useSearchParams } from 'next/navigation';

/**
 * The selection lives in the address. Each change is a history entry; Next keeps
 * `useSearchParams` in step with native `pushState` without a server round trip.
 */
function pushSelection(attempt: string | undefined) {
  const url = new URL(window.location.href);
  if (attempt === undefined) {
    url.searchParams.delete('attempt');
  } else {
    url.searchParams.set('attempt', attempt);
  }
  window.history.pushState(null, '', url);
}

export interface AttemptPick {
  attempt: string | undefined;
  /** Without an attempt, the view follows the latest again. */
  pickAttempt: (attempt: string | undefined) => void;
}

export function useAttemptPick(): AttemptPick {
  const search = useSearchParams();
  return {
    attempt: search.get('attempt') ?? undefined,
    pickAttempt: pushSelection,
  };
}
