'use client';

import { useEffect } from 'react';
import { removeOfOtherAccounts } from '../typed-text-store';

/** Removes what any other account than this one left in the tab. */
export function useTypedTextGuard(accountTag: string) {
  useEffect(() => {
    removeOfOtherAccounts(accountTag);
  }, [accountTag]);
}
