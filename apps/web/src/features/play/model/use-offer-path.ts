'use client';

import { useState } from 'react';

/**
 * Local offer-tree navigation only. Resets when the offer identity changes.
 * Must never clear or remount campaign command retry identity.
 */
export function useOfferPath(offerId: string | null | undefined) {
  const [path, setPath] = useState<string[]>([]);
  const [successorPaths, setSuccessorPaths] = useState<string[][]>([]);
  const [planHorizonGameSeconds, setPlanHorizonGameSeconds] = useState(60);
  const [seenOfferId, setSeenOfferId] = useState(offerId);

  // Synchronous reset during render: no committed frame shows the previous offer's path.
  if (seenOfferId !== offerId) {
    setSeenOfferId(offerId);
    setPath([]);
    setSuccessorPaths([]);
  }

  return {
    path,
    setPath,
    successorPaths,
    setSuccessorPaths,
    planHorizonGameSeconds,
    setPlanHorizonGameSeconds,
  };
}
