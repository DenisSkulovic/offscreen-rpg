'use client';

import { useState } from 'react';
import { isDefinitive } from '../refusals';
import { illustrationFailureText } from '../story-text';
import type { IllustrationRequest } from './use-illustration-request';

/**
 * What became of a press on an offered picture, as its frame tells it. An unknown outcome is
 * settled, for good, by a read that shows the picture being drawn (SPW-75, SPW-123).
 */
export function useOfferFailure(
  isBeingDrawn: boolean,
  { status, error }: Pick<IllustrationRequest, 'status' | 'error'>,
): { failure: string | null; status: IllustrationRequest['status'] } {
  const [settled, setSettled] = useState<Error | null>(null);
  if (isBeingDrawn && error && !isDefinitive(error) && settled !== error) {
    setSettled(error);
  }
  if (!error) {
    return { failure: null, status };
  }
  return error === settled
    ? { failure: null, status: 'idle' }
    : {
        failure: illustrationFailureText(error, 'order the same picture'),
        status,
      };
}
