'use client';

import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import {
  ApiError,
  type JsonParser,
  problemSchema,
  requestJson,
} from '@offscreen/web-http';
import { useScope } from './use-page-scope';

export interface RestoreCommand {
  /** Still `pending` once the page is being left. `expired`: the time to restore has passed. */
  status: 'idle' | 'pending' | 'failed' | 'expired';
  restore: () => void;
}

/** A `204` carries no body. */
const NOTHING: JsonParser<null> = {
  safeParse: (value) =>
    value === undefined ? { success: true, data: null } : { success: false },
};

/** Restores the closed account of this session, and leaves for home once the server confirms it. */
export function useRestoreAccount(): RestoreCommand {
  const { ownerTag } = useScope('A restoration');
  const sentRef = useRef(false);
  const request = useMutation({
    mutationFn: (_: null, { meta }) =>
      requestJson({
        path: '/api/account/restoration',
        method: 'POST',
        ownerTag,
        expectedStatus: 204,
        schema: NOTHING,
        problemSchema,
        ...(meta && { signal: meta.scope }),
      }),
    // Not a callback of `mutate`: the account is open again, also if this control no longer is on
    // the page. `replace`, so that Back does not return to a page with nothing to restore.
    onSuccess: () => {
      window.location.replace('/home');
    },
    onError: () => {
      sentRef.current = false;
    },
  });

  const expired =
    request.error instanceof ApiError &&
    request.error.code === 'restore_expired';
  return {
    status: expired ? 'expired' : STATUS[request.status],
    restore: () => {
      // The state alone lets a second press in the same turn through.
      if (sentRef.current) {
        return;
      }
      sentRef.current = true;
      request.mutate(null);
    },
  };
}

const STATUS = {
  idle: 'idle',
  pending: 'pending',
  success: 'pending',
  error: 'failed',
} as const;
