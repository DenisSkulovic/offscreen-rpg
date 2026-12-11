'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type {
  LaunchQuoteResponse,
  LaunchSelection,
} from '@offscreen/story-play/schemas';
import { launchQuoteOptions, refusalCode } from './queries';

/** The quote is asked for once the selection has stopped changing for this long. */
const QUOTE_SETTLE_MS = 400;

/** The selection once it has not changed for a moment; `null` while it is changing. */
function useSettled(selection: LaunchSelection | null): LaunchSelection | null {
  const key = JSON.stringify(selection);
  const [settled, setSettled] = useState({ key, selection });
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled({ key, selection });
    }, QUOTE_SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key identifies the selection
  }, [key]);
  return settled.key === key ? settled.selection : null;
}

/**
 * The quote of exactly the current selection while it can still be consented to. An edit,
 * a stale quote or a missing one shows nothing, so nothing can be started from it.
 */
export function useStartQuote(
  ownerTag: string,
  selection: LaunchSelection | null,
  enabled: boolean,
): {
  shown: LaunchQuoteResponse | null;
  reading: boolean;
  refused: string | null;
} {
  const settled = useSettled(selection);
  const quote = useQuery({
    ...launchQuoteOptions(ownerTag, settled),
    enabled,
  });
  const current = settled !== null;
  return {
    shown: current && quote.data && !quote.isStale ? quote.data : null,
    reading: current && quote.isFetching,
    refused: current ? refusalCode(quote.error) : null,
  };
}
