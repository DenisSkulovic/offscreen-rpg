'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { startOfferOptions } from './queries';

/** The start offer of the mode the developer's checkbox chooses: live unless ticked (STW-48). */
export function useModeOffer(ownerTag: string) {
  const [scripted, setScripted] = useState(false);
  const liveOffer = useQuery(startOfferOptions(ownerTag, 'live'));
  // Answered only where the scripted mode is offered, which a release never does.
  const scriptedOffer = useQuery(startOfferOptions(ownerTag, 'scripted'));
  return {
    mode: scripted ? ('scripted' as const) : ('live' as const),
    offer: scripted ? scriptedOffer : liveOffer,
    scriptedOffered: scriptedOffer.data !== undefined,
    setScripted,
  };
}
