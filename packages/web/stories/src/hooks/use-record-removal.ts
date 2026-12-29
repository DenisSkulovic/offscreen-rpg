'use client';

import { useEffect } from 'react';
import { resolveAccepted } from '../start-record';

/** Only a read that finds the start resolves this tab's record of it (STW-19, STW-25). */
export function useRecordRemoval(
  accountTag: string,
  clientKey: string,
  found: boolean,
) {
  useEffect(() => {
    if (found) {
      resolveAccepted(accountTag, clientKey);
    }
  }, [found, accountTag, clientKey]);
}
