'use client';
import { isOwnerRefusal } from '@offscreen/authn-web';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useSyncExternalStore } from 'react';
import {
  launchSelectionSchema,
  quoteTokenSchema,
  type LaunchQuoteResponse,
  type LaunchRequest,
  type LaunchSelection,
} from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import { z } from 'zod';
import {
  getLaunch,
  launchQuoteOptions,
  putLaunch,
  quoteFreshFor,
} from './queries';

/** What the tab keeps of a start it sent: its identity, its quote and the participant's own selection. */
const recordSchema = z.strictObject({
  launchId: z.uuid(),
  quoteToken: quoteTokenSchema,
  selection: launchSelectionSchema,
});

export type LaunchRecord = z.infer<typeof recordSchema>;

/* `sessionStorage` is the store, so a reload sees the same unresolved start. */
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const emit = () => {
  listeners.forEach((listener) => {
    listener();
  });
};

/** The record belongs to the session incarnation that wrote it. */
const recordKey = (ownerTag: string) => `offscreen.launch.${ownerTag}`;

/** `undefined`: storage could not be read, which says nothing about what it holds. */
function readRaw(key: string): string | null | undefined {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return undefined;
  }
}

/** `unreadable` is not absence: the record is kept and nothing new may be sent. */
type Stored = LaunchRecord | 'absent' | 'unreadable';

function parseStored(raw: string | null | undefined): Stored {
  if (raw === null) {
    return 'absent';
  }
  try {
    return recordSchema.parse(JSON.parse(raw ?? ''));
  } catch {
    return 'unreadable';
  }
}

/** Only for a receipt, a pre-admission refusal or `launch_not_admitted`. */
export function clearLaunchRecord(ownerTag: string, launchId: string) {
  const key = recordKey(ownerTag);
  const stored = parseStored(readRaw(key));
  if (typeof stored === 'string' || stored.launchId !== launchId) {
    return;
  }
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    return;
  }
  emit();
}

function useStoredLaunch(ownerTag: string): Stored {
  const key = recordKey(ownerTag);
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(key),
    () => null,
  );
  return useMemo(() => parseStored(raw), [raw]);
}

export function useLaunchRecord(ownerTag: string): LaunchRecord | null {
  const stored = useStoredLaunch(ownerTag);
  return typeof stored === 'string' ? null : stored;
}

/**
 * Refusals the owner guarantees happened before any admission (FSX §4.1).
 * The status is the canonical pair; a matching code on another status is not definitive.
 */
const PRE_ADMISSION_STATUS = new Map<string, number>([
  ['invalid_request', 400],
  ['insufficient_allowance', 402],
  ['forbidden', 403],
  ['invalid_origin', 403],
  ['inspection_not_permitted', 403],
  ['hold_not_permitted', 403],
  ['selection_stale', 409],
  ['quote_expired', 409],
  ['quote_invalid', 409],
  ['body_too_large', 413],
  ['unsupported_media_type', 415],
  ['premise_too_long', 422],
  ['too_many_references', 422],
  ['unsupported_customization', 422],
  ['conflicting_setting', 422],
  ['invalid_selection', 422],
  ['copy_first', 422],
  ['web_owner_required', 428],
]);

export function isPreAdmissionRefusal(error: unknown): error is ApiError {
  if (!(error instanceof ApiError)) {
    return false;
  }
  return PRE_ADMISSION_STATUS.get(error.code) === error.status;
}

type OpeningPolicy = NonNullable<LaunchRequest['openingPolicy']>;

/**
 * `not_sent`: nothing was recorded or sent (the session ended first).
 * `unknown`: the start may have been admitted; only its status read can tell.
 */
export type LaunchOutcome =
  'storage_unavailable' | 'not_sent' | 'unknown' | { refused: string } | 'sent';

interface Start {
  /** The quote whose maximum was shown with the control: its token is the consent. */
  quote: LaunchQuoteResponse;
  selection: LaunchSelection;
  openingPolicy: OpeningPolicy;
}

function scopeOf(meta: Record<string, unknown> | undefined) {
  return meta?.scope as AbortSignal | undefined;
}

/** Written before the request; `false` when the tab cannot keep it. */
function writeRecord(key: string, record: z.input<typeof recordSchema>) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(record));
  } catch {
    return false;
  }
  emit();
  return true;
}

/** After a lost or unacknowledged answer: one status read, never a resend. */
async function confirmByStatus(
  ownerTag: string,
  { launchId, quoteToken }: LaunchQuoteResponse,
): Promise<boolean> {
  try {
    await getLaunch(ownerTag, launchId, quoteToken);
    return true;
  } catch (error) {
    if (isOwnerRefusal(error)) {
      throw error;
    }
    return false;
  }
}

/** Sends the start once with the shown quote's consent. */
function useStartMutation(
  ownerTag: string,
  onSent: (launchId: string) => void,
) {
  const queryClient = useQueryClient();
  const key = recordKey(ownerTag);
  return useMutation({
    // Never paused and replayed later: no offline queue (FSX §5.1).
    networkMode: 'always',
    retry: false,
    mutationFn: async (
      { quote, selection, openingPolicy }: Start,
      { meta },
    ): Promise<LaunchOutcome> => {
      // Aborted once the session scope is known to be over.
      const scope = scopeOf(meta);
      if (scope?.aborted) {
        return 'not_sent';
      }
      // One quote carries one consent: the next start is quoted again.
      queryClient.removeQueries({
        queryKey: launchQuoteOptions(ownerTag, selection).queryKey,
      });
      const { launchId, quoteToken, effectiveSelection } = quote;
      if (!writeRecord(key, { launchId, quoteToken, selection })) {
        return 'storage_unavailable';
      }
      const arrived = (): LaunchOutcome => {
        clearLaunchRecord(ownerTag, launchId);
        // The receipt resolves the record; a dead scope moves nobody.
        if (!scope?.aborted) {
          onSent(launchId);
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
          clearLaunchRecord(ownerTag, launchId);
          return { refused: error.code };
        }
        if (isOwnerRefusal(error)) {
          throw error;
        }
      }
      if (scope?.aborted || !(await confirmByStatus(ownerTag, quote))) {
        return 'unknown';
      }
      return arrived();
    },
  });
}

/**
 * Starting is one action: the click consents to the quote shown with the control and sends
 * the start once with it. A quote no longer fresh sends nothing; a new one is read and shown.
 */
export function useLaunch({ ownerTag }: Readonly<{ ownerTag: string }>) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const stored = useStoredLaunch(ownerTag);
  const sentRef = useRef(false);
  const key = recordKey(ownerTag);
  const start = useStartMutation(ownerTag, (launchId) => {
    router.push(`/stories/launches/${launchId}`);
  });

  return {
    record: typeof stored === 'string' ? null : stored,
    /** No start may be sent while one is unresolved or its record cannot be read. */
    blocked: stored !== 'absent',
    unreadable: stored === 'unreadable',
    sending: start.isPending,
    outcome: start.data ?? (start.isError ? ('unknown' as const) : null),
    start(request: Start) {
      // Synchronous guards: pending state alone lets a double click through. An
      // unresolved record is never overwritten, and a scope already over sends nothing.
      const scope = scopeOf(queryClient.getDefaultOptions().mutations?.meta);
      if (sentRef.current || readRaw(key) !== null || scope?.aborted) {
        return;
      }
      if (quoteFreshFor(request.quote) === 0) {
        // The shown maximum can no longer be consented to: show a fresh one instead.
        queryClient
          .invalidateQueries({
            queryKey: launchQuoteOptions(ownerTag, request.selection).queryKey,
          })
          .catch(() => undefined);
        return;
      }
      sentRef.current = true;
      start.mutate(request, {
        onSettled: (outcome) => {
          // A sent start stays sent: this screen never sends another before it navigates.
          if (outcome !== 'sent') {
            sentRef.current = false;
          }
        },
      });
    },
  };
}
