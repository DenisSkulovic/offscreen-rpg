/* eslint-disable -- disposable investigation specimen, not product source */
'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useSyncExternalStore } from 'react';
import type {
  EffectiveSelection,
  LaunchQuoteResponse,
  LaunchRequest,
} from '@offscreen/story-play/schemas';
import {
  getLaunch,
  isOwnerRefusal,
  putLaunch,
  StoriesRequestError,
} from '@repo/packages/web/stories/src/queries';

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
  if (!raw) return null;
  try {
    return JSON.parse(raw) as LaunchPointer;
  } catch {
    return null;
  }
}

/** Only for a receipt, a pre-admission refusal or `launch_not_admitted`. */
export function clearLaunchPointer(userId: string, launchId: string) {
  const key = pointerKey(userId);
  if (parsePointer(readRaw(key))?.operationId !== launchId) return;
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

/** Refusals the owner guarantees happened before any admission (FSX §4.1). */
const PRE_ADMISSION_REFUSALS = new Set([
  'invalid_request',
  'insufficient_allowance',
  'forbidden',
  'invalid_origin',
  'inspection_not_permitted',
  'hold_not_permitted',
  'selection_stale',
  'quote_expired',
  'quote_invalid',
  'invalid_selection',
  'copy_first',
  'premise_too_long',
  'too_many_references',
  'unsupported_customization',
  'conflicting_setting',
  'body_too_large',
  'unsupported_media_type',
  'web_owner_required',
]);

export function isPreAdmissionRefusal(
  error: unknown,
): error is StoriesRequestError {
  return (
    error instanceof StoriesRequestError &&
    error.status >= 400 &&
    error.status < 500 &&
    PRE_ADMISSION_REFUSALS.has(error.code)
  );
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
    mutationFn: async (
      {
        quote,
        openingPolicy,
      }: {
        quote: LaunchQuoteResponse;
        openingPolicy: OpeningPolicy;
      },
      { meta },
    ): Promise<LaunchOutcome> => {
      const scope = meta?.scope as AbortSignal | undefined;
      if (scope?.aborted) return 'unknown';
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
        // The receipt resolves the pointer; a dead scope moves nobody.
        if (!scope?.aborted) router.push(`/stories/launches/${launchId}`);
        return 'sent';
      };
      try {
        const receipt = await putLaunch(ownerTag, launchId, {
          selection: effectiveSelection,
          quoteToken,
          openingPolicy,
        });
        if (receipt.launchId === launchId) return arrived();
      } catch (error) {
        if (isPreAdmissionRefusal(error)) {
          clearLaunchPointer(userId, launchId);
          return { refused: error.code };
        }
        if (isOwnerRefusal(error)) throw error;
      }
      if (scope?.aborted) return 'unknown';
      // The launch may have committed: one status read, never a resend.
      try {
        await getLaunch(ownerTag, launchId, quoteToken);
      } catch (error) {
        if (isOwnerRefusal(error)) throw error;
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
      if (inFlight.current || readRaw(key) !== null) return;
      inFlight.current = true;
      begin.mutate({ quote, openingPolicy });
    },
  };
}
