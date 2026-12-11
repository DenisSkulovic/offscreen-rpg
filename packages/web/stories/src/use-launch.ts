'use client';
import { isOwnerRefusal } from '@offscreen/authn-web';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useSyncExternalStore } from 'react';
import {
  effectiveSelectionSchema,
  type LaunchQuoteResponse,
  type LaunchRequest,
  microusdSchema,
  phaseCapsSchema,
} from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import { z } from 'zod';
import { getLaunch, putLaunch } from './queries';

const pointerSchema = z.object({
  kind: z.literal('launch'),
  operationId: z.string().min(1),
  initiatingUserId: z.string().min(1),
  createdAt: z.string().min(1),
  localDraftRef: z.string().min(1),
  selection: effectiveSelectionSchema,
  consent: z.object({
    total: microusdSchema,
    phaseCaps: phaseCapsSchema,
    expiresAt: z.string().min(1),
  }),
  quoteToken: z.string().min(1),
});

/** A sent launch whose outcome is not known yet (FSX §5.1). No token of the session. */
export type LaunchPointer = z.infer<typeof pointerSchema>;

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

/** `undefined`: storage could not be read, which says nothing about what it holds. */
function readRaw(key: string): string | null | undefined {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return undefined;
  }
}

/** `unreadable` is not absence: the record is kept and nothing new may be sent. */
type Stored = LaunchPointer | 'absent' | 'unreadable';

function parseStored(raw: string | null | undefined): Stored {
  if (raw === null) {
    return 'absent';
  }
  try {
    return pointerSchema.parse(JSON.parse(raw ?? ''));
  } catch {
    return 'unreadable';
  }
}

/** Only for a receipt, a pre-admission refusal or `launch_not_admitted`. */
export function clearLaunchPointer(userId: string, launchId: string) {
  const key = pointerKey(userId);
  const stored = parseStored(readRaw(key));
  if (typeof stored === 'string' || stored.operationId !== launchId) {
    return;
  }
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    return;
  }
  emit();
}

function useStoredLaunch(userId: string): Stored {
  const key = pointerKey(userId);
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(key),
    () => null,
  );
  return useMemo(() => parseStored(raw), [raw]);
}

export function useLaunchPointer(userId: string): LaunchPointer | null {
  const stored = useStoredLaunch(userId);
  return typeof stored === 'string' ? null : stored;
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
  const stored = useStoredLaunch(userId);
  const pointer = typeof stored === 'string' ? null : stored;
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
      // Aborted once the session scope is known to be over.
      const scope = meta?.scope as AbortSignal | undefined;
      if (scope?.aborted) {
        return 'unknown';
      }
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
        if (!scope?.aborted) {
          router.push(`/stories/launches/${launchId}`);
        }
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
      if (scope?.aborted) {
        return 'unknown';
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
    /** No launch may be sent while one is unresolved or its record cannot be read. */
    blocked: stored !== 'absent',
    unreadable: stored === 'unreadable',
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
