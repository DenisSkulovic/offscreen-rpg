'use client';

import { useState } from 'react';

/** Counts the accounts replaced; an account appearing where there was none is not one (ADW-22, ADW-59). */
export function useAccountGeneration(accountId: string | null): number {
  const [seen, setSeen] = useState({ accountId, generation: 0 });
  if (accountId !== seen.accountId) {
    setSeen({
      accountId,
      generation: seen.generation + (seen.accountId === null ? 0 : 1),
    });
  }
  return seen.generation;
}
