'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useSyncExternalStore } from 'react';
import type {
  EffectiveSelection,
  LaunchQuoteResponse,
  LaunchRequest,
} from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import { getLaunch, isOwnerRefusal, putLaunch } from './queries';

/** A sent launch whose outcome is not known yet (FSX §5.1). No token of the session. */
export type LaunchPointer = {
  kind: 'launch';
  operationId: string;
  initiatingUserId: string;
  createdAt: string;
  localDraftRef: string;
  selection: EffectiveSelection;
  consent: Pick<LaunchQuoteResponse, 'total' | 'phaseCaps' | 'expiresAt'>;
  quoteToken: string;
};

/* `sessionStorage` is the store, so a reload sees the same unresolved launch. */
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const emit = () => listeners.forEach((listener) => listener());

const pointerKey = (userId: string) => `offscreen.launch.${userId}`;

function readRaw(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function parsePointer(raw: string | null): LaunchPointer | null {
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as LaunchPointer;
  } catch {
    return null;
  }
}

/** Only for a receipt, a pre-admission refusal or `launch_not_admitted`. */
export function clearLaunchPointer(userId: string, launchId: string) {
  const key = pointerKey(userId);
  if (parsePointer(readRaw(key))?.operationId !== launchId) {
    return;
  }
  window.sessionStorage.removeItem(key);
  emit();
}

export function useLaunchPointer(userId: string): LaunchPointer | null {
  const key = pointerKey(userId);
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(key),
    () => null,
  );
  return useMemo(() => parsePointer(raw), [raw]);
}

/**
 * Refusals the owner guarantees happened before any admission (FSX §4.1).
 * The status is the canonical pair; a matching code on another status is not definitive.
 */
const PRE_ADMISSION_STATUS = {
  invalid_request: 400,
  insufficient_allowance: 402,
  forbidden: 403,
  invalid_origin: 403,
  inspection_not_permitted: 403,
  hold_not_permitted: 403,
  selection_stale: 409,
  quote_expired: 409,
  quote_invalid: 409,
  body_too_large: 413,
  unsupported_media_type: 415,
  premise_too_long: 422,
  too_many_references: 422,
  unsupported_customization: 422,
  conflicting_setting: 422,
  invalid_selection: 422,
  copy_first: 422,
  web_owner_required: 428,
} as const;

export function isPreAdmissionRefusal(error: unknown): error is ApiError {
  if (!(error instanceof ApiError)) {
    return false;
  }
  const expected =
    PRE_ADMISSION_STATUS[error.code as keyof typeof PRE_ADMISSION_STATUS];
  return expected === error.status;
}

type OpeningPolicy = NonNullable<LaunchRequest['openingPolicy']>;

export type LaunchOutcome =
  'storage_unavailable' | 'unknown' | { refused: string } | 'sent';

export function useLaunch({
  userId,
  ownerTag,
}: Readonly<{ userId: string; ownerTag: string }>) {
  const router = useRouter();
  const pointer = useLaunchPointer(userId);
  const inFlight = useRef(false);
  const key = pointerKey(userId);

  const begin = useMutation({
    // Never paused and replayed later: no offline queue (FSX §5.1).
    networkMode: 'always',
    retry: false,
    mutationFn: async ({
      quote,
      openingPolicy,
    }: {
      quote: LaunchQuoteResponse;
      openingPolicy: OpeningPolicy;
    }): Promise<LaunchOutcome> => {
      const { launchId, quoteToken, effectiveSelection } = quote;
      const record: LaunchPointer = {
        kind: 'launch',
        operationId: launchId,
        initiatingUserId: userId,
        createdAt: new Date().toISOString(),
        localDraftRef: key,
        selection: effectiveSelection,
        consent: {
          total: quote.total,
          phaseCaps: quote.phaseCaps,
          expiresAt: quote.expiresAt,
        },
        quoteToken,
      };
      // Written before the fetch; without it nothing is sent.
      try {
        window.sessionStorage.setItem(key, JSON.stringify(record));
      } catch {
        return 'storage_unavailable';
      }
      emit();
      const arrived = (): LaunchOutcome => {
        clearLaunchPointer(userId, launchId);
        router.push(`/stories/launches/${launchId}`);
        return 'sent';
      };
      try {
        const receipt = await putLaunch(ownerTag, launchId, {
          selection: effectiveSelection,
          quoteToken,
          openingPolicy,
        });
        if (receipt.launchId === launchId) {
          return arrived();
        }
      } catch (error) {
        if (isPreAdmissionRefusal(error)) {
          clearLaunchPointer(userId, launchId);
          return { refused: error.code };
        }
        if (isOwnerRefusal(error)) {
          throw error;
        }
      }
      // The launch may have committed: one status read, never a resend.
      try {
        await getLaunch(ownerTag, launchId, quoteToken);
      } catch (error) {
        if (isOwnerRefusal(error)) {
          throw error;
        }
        return 'unknown';
      }
      return arrived();
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });

  return {
    pointer,
    sending: begin.isPending,
    outcome: begin.data ?? (begin.isError ? ('unknown' as const) : null),
    begin(quote: LaunchQuoteResponse, openingPolicy: OpeningPolicy) {
      // Synchronous guards: pending state alone lets a double click through. An
      // unresolved pointer is never overwritten.
      if (inFlight.current || readRaw(key) !== null) {
        return;
      }
      inFlight.current = true;
      begin.mutate({ quote, openingPolicy });
    },
  };
}
