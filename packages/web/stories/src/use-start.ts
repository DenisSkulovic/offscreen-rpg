'use client';
import { ApiError, isOwnerRefusal } from '@offscreen/web-http';
import { startInputSchema } from '@offscreen/story-play/schemas';
import type { StartInput } from '@offscreen/story-play/schemas';
import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useSyncExternalStore } from 'react';
import { postStart, startStateOptions } from './queries';

/**
 * What the tab keeps of a start it sent: the client key, the maximum sent and the participant's
 * own selection (STW-19). It is the start's own input, parsed when read (STW-18).
 */
export type StartRecord = StartInput;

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
const recordKey = (ownerTag: string) => `offscreen.start.${ownerTag}`;

/** `undefined`: storage could not be read, which says nothing about what it holds. */
function readRaw(key: string): string | null | undefined {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return undefined;
  }
}

/** `unreadable` is not absence: the record is kept and nothing new may be sent. */
type Stored = StartRecord | 'absent' | 'unreadable';

function parseStored(raw: string | null | undefined): Stored {
  if (raw === null) {
    return 'absent';
  }
  try {
    return startInputSchema.parse(JSON.parse(raw ?? ''));
  } catch {
    return 'unreadable';
  }
}

/** Only once the start resolved: it was refused before admission or the server answered for it. */
export function clearStartRecord(ownerTag: string, clientKey: string) {
  const key = recordKey(ownerTag);
  const stored = parseStored(readRaw(key));
  if (typeof stored === 'string' || stored.clientKey !== clientKey) {
    return;
  }
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    return;
  }
  emit();
}

function useStoredStart(ownerTag: string): Stored {
  const key = recordKey(ownerTag);
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(key),
    () => null,
  );
  return useMemo(() => parseStored(raw), [raw]);
}

export function useStartRecord(ownerTag: string): StartRecord | null {
  const stored = useStoredStart(ownerTag);
  return typeof stored === 'string' ? null : stored;
}

/**
 * Refusals the API publishes as made before any admission, each with its canonical status
 * (the HTTP contract). `start_conflict` and `outcome_uncertain` are not: the start may exist.
 */
const PRE_ADMISSION_STATUS: ReadonlyMap<string, number> = new Map([
  ['invalid_input', 400],
  ['allowance_used_up', 402],
  ['live_writing_unavailable', 403],
  ['not_found', 404],
  ['maximum_changed', 409],
  ['profile_unavailable', 422],
  ['mode_unavailable', 422],
  ['inspection_unavailable', 422],
  ['not_offered', 422],
  ['writing_unavailable', 503],
  ['writer_busy', 503],
]);

export function isPreAdmissionRefusal(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    PRE_ADMISSION_STATUS.get(error.code) === error.status
  );
}

/**
 * `not_sent`: nothing was recorded or sent. `unknown`: the start may have been admitted and the
 * server's read by client key has not answered. `not_found`: that read found nothing yet, which
 * does not prove the start will not commit (STW-25).
 */
export type StartOutcome =
  | 'storage_unavailable'
  | 'not_sent'
  | 'unknown'
  | 'not_found'
  | { refused: string; maximum?: string }
  | 'sent';

function scopeOf(meta: Record<string, unknown> | undefined) {
  const scope = meta?.scope;
  return scope instanceof AbortSignal ? scope : undefined;
}

/** Written before the request; `false` when the tab cannot keep it. */
function writeRecord(key: string, record: StartRecord) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(record));
  } catch {
    return false;
  }
  emit();
  return true;
}

/** What the participant chose, before the tab gives it a client key. */
export type StartRequest = Omit<StartInput, 'clientKey'>;

/** A new start gets a client key and is recorded before it is sent; one sent again is the record. */
function recordToSend(
  key: string,
  sent: StartRequest | StartRecord,
): StartRecord | null {
  if ('clientKey' in sent) {
    return sent;
  }
  const record = { clientKey: crypto.randomUUID(), ...sent };
  return writeRecord(key, record) ? record : null;
}

/** What a pre-admission refusal tells the participant. */
function refusedOutcome(error: ApiError): StartOutcome {
  const { maximum } = error.problem ?? {};
  return {
    refused: error.code,
    ...(typeof maximum === 'string' && { maximum }),
  };
}

/** After a lost or unacknowledged answer: one read by the same client key, never a resend. */
async function readByClientKey(
  queryClient: QueryClient,
  ownerTag: string,
  clientKey: string,
): Promise<'found' | 'not_found' | 'unknown'> {
  try {
    const state = await queryClient.query(
      startStateOptions(ownerTag, clientKey),
    );
    // Finding nothing is not proof: the lost request may still commit, so the record stays.
    return state.state === 'not_found' ? 'not_found' : 'found';
  } catch (error) {
    if (isOwnerRefusal(error)) {
      throw error;
    }
    return 'unknown';
  }
}

/**
 * Sends a new start, or the recorded one again at the participant's request (STW-16). A lost
 * answer is followed by one read by client key, never an automatic resend.
 */
function useStartMutation(
  ownerTag: string,
  onSent: (clientKey: string) => void,
) {
  const queryClient = useQueryClient();
  const key = recordKey(ownerTag);
  return useMutation({
    // Never paused and replayed later: no offline queue (STW-16).
    networkMode: 'always',
    retry: false,
    mutationFn: async (
      sent: StartRequest | StartRecord,
      { meta },
    ): Promise<StartOutcome> => {
      // Aborted once the session scope is known to be over.
      const scope = scopeOf(meta);
      if (scope?.aborted) {
        return 'not_sent';
      }
      const record = recordToSend(key, sent);
      if (!record) {
        return 'storage_unavailable';
      }
      const { clientKey } = record;
      const arrived = (): StartOutcome => {
        clearStartRecord(ownerTag, clientKey);
        // The answer resolves the record; a dead scope moves nobody.
        if (!scope?.aborted) {
          onSent(clientKey);
        }
        return 'sent';
      };
      try {
        await postStart(ownerTag, record);
        return arrived();
      } catch (error) {
        if (isPreAdmissionRefusal(error)) {
          clearStartRecord(ownerTag, clientKey);
          return refusedOutcome(error);
        }
        if (isOwnerRefusal(error)) {
          throw error;
        }
      }
      if (scope?.aborted) {
        return 'unknown';
      }
      const found = await readByClientKey(queryClient, ownerTag, clientKey);
      return found === 'found' ? arrived() : found;
    },
  });
}

/**
 * Starting is one action: the click sends the start once with the maximum shown beside the
 * control as the participant's agreement (STW-34).
 */
export function useStart({ ownerTag }: Readonly<{ ownerTag: string }>) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const stored = useStoredStart(ownerTag);
  const sentRef = useRef(false);
  const key = recordKey(ownerTag);
  const start = useStartMutation(ownerTag, (clientKey) => {
    router.push(`/stories/starts/${encodeURIComponent(clientKey)}`);
  });
  const send = (sent: StartRequest | StartRecord) => {
    // Synchronous guards: pending state alone lets a double click through, and a scope
    // already over sends nothing. A new start never overwrites an unresolved record.
    const scope = scopeOf(queryClient.getDefaultOptions().mutations?.meta);
    if (sentRef.current || scope?.aborted) {
      return;
    }
    sentRef.current = true;
    start.mutate(sent, {
      onSettled: (outcome) => {
        // A sent start stays sent: this screen never sends another before it navigates.
        if (outcome !== 'sent') {
          sentRef.current = false;
        }
      },
    });
  };

  return {
    record: typeof stored === 'string' ? null : stored,
    /** No start may be sent while one is unresolved or its record cannot be read. */
    blocked: stored !== 'absent',
    unreadable: stored === 'unreadable',
    sending: start.isPending,
    /** The mode of the last start sent, and whether it was the recorded one sent again. */
    sentMode: start.variables?.mode,
    resent: start.variables !== undefined && 'clientKey' in start.variables,
    outcome: start.data ?? (start.isError ? ('unknown' as const) : null),
    start(request: StartRequest) {
      if (readRaw(key) === null) {
        send(request);
      }
    },
    /** The participant's explicit send of the unresolved start, exactly as recorded (STW-16). */
    sendAgain: () => {
      const recorded = parseStored(readRaw(key));
      if (typeof recorded !== 'string') {
        send(recorded);
      }
    },
  };
}
