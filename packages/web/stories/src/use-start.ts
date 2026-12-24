'use client';
import { isOwnerRefusal } from '@offscreen/web-http';
import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { launchStatusHref } from './paths';
import { postStart, startStateOptions, storyListQueryOptions } from './queries';
import { isPreAdmissionRefusal, refusedOutcome } from './refusals';
import { clearStartRecord, recordToSend, storedStart } from './start-record';
import type { StartOutcome, StartRecord, StartRequest } from './start.types';
import { useStoredStart } from './use-start-record';

function readScope(meta: Record<string, unknown> | undefined) {
  const scope = meta?.scope;
  return scope instanceof AbortSignal ? scope : undefined;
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
  return useMutation({
    // Never paused and replayed later: no offline queue (STW-16).
    networkMode: 'always',
    retry: false,
    mutationFn: async (
      sent: StartRequest | StartRecord,
      { meta },
    ): Promise<StartOutcome> => {
      // Aborted once the session scope is known to be over.
      const scope = readScope(meta);
      if (scope?.aborted) {
        return 'not_sent';
      }
      const record = recordToSend(ownerTag, sent);
      if (!record) {
        return 'storage_unavailable';
      }
      const { clientKey } = record;
      const arrived = (): StartOutcome => {
        clearStartRecord(ownerTag, clientKey);
        // The answer resolves the record; a dead scope reads nothing and moves nobody.
        if (!scope?.aborted) {
          const { queryKey } = storyListQueryOptions(ownerTag);
          // A read already under way may predate the start, so it is not joined.
          queryClient
            .cancelQueries({ queryKey })
            .then(() => queryClient.invalidateQueries({ queryKey }))
            .catch(() => undefined);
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

/** New Story screens on the page: whoever left and came back is on it, though not on the one that sent. */
let screensShown = 0;

/**
 * Starting is one action: the click sends the start once with the maximum shown beside the
 * control as the participant's agreement (STW-34).
 */
export function useStart({ ownerTag }: Readonly<{ ownerTag: string }>) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const stored = useStoredStart(ownerTag);
  const sentRef = useRef(false);
  useEffect(() => {
    screensShown += 1;
    return () => {
      screensShown -= 1;
    };
  }, []);
  const start = useStartMutation(ownerTag, (clientKey) => {
    // Whoever is elsewhere by now is not pulled away from there (STW-49).
    if (screensShown > 0) {
      router.push(launchStatusHref(clientKey));
    }
  });
  const send = (sent: StartRequest | StartRecord) => {
    // Synchronous guards: pending state alone lets a double click through, and a scope
    // already over sends nothing. A new start never overwrites an unresolved record.
    const scope = readScope(queryClient.getDefaultOptions().mutations?.meta);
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
      if (storedStart(ownerTag) === 'absent') {
        send(request);
      }
    },
    /** The participant's explicit send of the unresolved start, exactly as recorded (STW-16). */
    sendAgain: () => {
      const recorded = storedStart(ownerTag);
      if (typeof recorded !== 'string') {
        send(recorded);
      }
    },
  };
}
