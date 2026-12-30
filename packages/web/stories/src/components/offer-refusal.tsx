'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import { ReadFailure } from '@offscreen/design-system';
import { offerProblem, type OfferRefusal } from '../refusals';

interface OfferRefusalNoticeProps {
  /** Names the message, so that Begin can be described by it. */
  id: string;
  refusal: OfferRefusal | null;
  /** The read of the start offer. */
  offer: Pick<UseQueryResult, 'isFetching'> & {
    refetch: () => Promise<unknown>;
  };
}

/** Why nothing can be started now, said before anything is written (STW-142, STW-143). */
export function OfferRefusalNotice({
  id,
  refusal,
  offer,
}: OfferRefusalNoticeProps) {
  if (refusal === null) {
    return null;
  }
  return (
    <ReadFailure
      id={id}
      title={offerProblem(refusal)}
      onRetry={offer.refetch}
      retrying={offer.isFetching}
    />
  );
}
