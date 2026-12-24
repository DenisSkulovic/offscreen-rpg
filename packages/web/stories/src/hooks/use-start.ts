'use client';

import { isOwnerRefusal } from '@offscreen/web-http';
import {
  type MutationState,
  type QueryClient,
  useMutation,
  useMutationState,
  useQueryClient,
} from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { launchStatusHref } from '../address';
import {
  postStart,
  startMutationKey,
  startStateOptions,
  storyListOptions,
} from '../queries';
import { isStartRefusal, refusedOutcome } from '../refusals';
import { clearStartRecord, recordToSend, storedStart } from '../start-record';
import { hasArrived } from '../start-request';
import type {
  LastStart,
  RefusedStart,
  StartOutcome,
  StartRecord,
  StartRequest,
  StoredStart,
} from '../start.types';
import { useStoredStart } from './use-stored-start';

export interface Start {
  /** Unless it is `absent`, no other start may be sent. */
  stored: StoredStart;
  last: LastStart | null;
  send: (request: StartRequest) => void;
  /** The participant's explicit send of the unresolved start, exactly as recorded (STW-16). */
  sendAgain: () => void;
}

/** New Story screens on the page: whoever left and came back is on it, though not on the one that sent. */
let screensShown = 0;

/** Starting is one action: a press sends the start once, with the maximum it carries (STW-34). */
export function useStart(ownerTag: string): Start {
  const router = useRouter();
  const client = useQueryClient();
  const stored = useStoredStart(ownerTag);
  const sentRef = useRef(false);
  useEffect(() => {
    screensShown += 1;
    return () => {
      screensShown -= 1;
    };
  }, []);

  const { mutate, status, data, variables } = useMutation({
    mutationKey: startMutationKey(ownerTag),
    mutationFn: (sent: StartRequest | StartRecord, { meta }) =>
      sendOnce(client, ownerTag, sent, meta?.scope),
    onSuccess: async (outcome, _sent, _held, { meta }) => {
      // The answer resolved the record; an ended session reads nothing and moves nobody.
      if (!hasArrived(outcome) || meta?.scope.aborted) {
        return;
      }
      // Whoever is elsewhere by now is not pulled away from there (STW-49).
      if (screensShown > 0) {
        router.push(launchStatusHref(outcome.arrived));
      }
      await readAgain(client, ownerTag, outcome.arrived);
    },
  });

  const sendGuarded = (sent: StartRequest | StartRecord) => {
    // The state alone lets a second press in the same turn through.
    if (sentRef.current) {
      return;
    }
    sentRef.current = true;
    mutate(sent, {
      onSettled: (outcome) => {
        // After one that arrived this screen sends no other before it navigates.
        sentRef.current = hasArrived(outcome);
      },
    });
  };

  return {
    stored,
    last: variables
      ? {
          mode: variables.mode,
          profileId: variables.profile?.id,
          resent: 'clientKey' in variables,
          outcome: status === 'pending' ? 'sending' : (data ?? 'unknown'),
        }
      : null,
    send: (request) => {
      // A new start never overwrites an unresolved record.
      if (storedStart(ownerTag) === 'absent') {
        sendGuarded(request);
      }
    },
    sendAgain: () => {
      const recorded = storedStart(ownerTag);
      if (typeof recorded !== 'string') {
        sendGuarded(recorded);
      }
    },
  };
}

/** The lists and the state of a start that arrived are read again (STW-49). */
async function readAgain(
  client: QueryClient,
  ownerTag: string,
  clientKey: string,
) {
  await Promise.all(
    [storyListOptions(ownerTag), startStateOptions(ownerTag, clientKey)].map(
      async ({ queryKey }) => {
        // A read already under way may predate the start, so it is not joined.
        await client.cancelQueries({ queryKey });
        await client.invalidateQueries({ queryKey });
      },
    ),
  );
}

/**
 * The refusal of the last start, for a page that did not send it (STW-21). TanStack keeps it for
 * five minutes after New Story was left.
 */
export function useLastRefusal(ownerTag: string): RefusedStart | null {
  const outcome = useMutationState<MutationState<StartOutcome>>({
    filters: { mutationKey: startMutationKey(ownerTag) },
  }).at(-1)?.data;
  return typeof outcome === 'object' && 'refused' in outcome ? outcome : null;
}

/**
 * Sends a new start, or the recorded one again (STW-16). A lost answer is followed by one read by
 * client key, never an automatic resend. The scope does not cancel the request: its answer still
 * resolves the record (STW-19).
 */
async function sendOnce(
  client: QueryClient,
  ownerTag: string,
  sent: StartRequest | StartRecord,
  scope: AbortSignal | undefined,
): Promise<StartOutcome> {
  if (scope?.aborted) {
    return 'not_sent';
  }
  const record = recordToSend(ownerTag, sent);
  if (!record) {
    return 'storage_unavailable';
  }
  const { clientKey } = record;
  try {
    await postStart(ownerTag, record);
  } catch (error) {
    if (isStartRefusal(error, 'clientKey' in sent)) {
      clearStartRecord(ownerTag, clientKey);
      return { ...refusedOutcome(error), clientKey };
    }
    if (isOwnerRefusal(error)) {
      throw error;
    }
    const found = scope?.aborted
      ? 'unknown'
      : await readByClientKey(client, ownerTag, clientKey);
    if (found !== 'found') {
      return found;
    }
  }
  clearStartRecord(ownerTag, clientKey);
  return { arrived: clientKey };
}

/** After a lost or unacknowledged answer: one read by the same client key, never a resend. */
async function readByClientKey(
  client: QueryClient,
  ownerTag: string,
  clientKey: string,
): Promise<'found' | 'not_found' | 'unknown'> {
  try {
    const { state } = await client.query(
      startStateOptions(ownerTag, clientKey),
    );
    // Finding nothing is not proof: the lost request may still commit, so the record stays.
    return state === 'not_found' ? 'not_found' : 'found';
  } catch (error) {
    if (isOwnerRefusal(error)) {
      throw error;
    }
    return 'unknown';
  }
}
