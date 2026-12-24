'use client';

import { useEffect } from 'react';
import { clearStartRecord } from '../start-record';

/** Only a read that finds the start resolves this tab's record of it (STW-19, STW-25). */
export function useRecordRemoval(
  ownerTag: string,
  clientKey: string,
  found: boolean,
) {
  useEffect(() => {
    if (found) {
      clearStartRecord(ownerTag, clientKey);
    }
  }, [found, ownerTag, clientKey]);
}
