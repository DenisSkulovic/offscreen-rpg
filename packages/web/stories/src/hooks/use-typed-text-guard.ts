'use client';

import { useEffect } from 'react';
import {
  isTypedBy,
  readRawTypedText,
  removeTypedText,
} from '../typed-text-store';

/** Removes the kept text of any other account than this one. */
export function useTypedTextGuard(accountTag: string) {
  useEffect(() => {
    if (!isTypedBy(readRawTypedText(), accountTag)) {
      removeTypedText();
    }
  }, [accountTag]);
}
