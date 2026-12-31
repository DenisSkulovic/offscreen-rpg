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
import { startersOptions } from '../starter-queries';
import { isStartRefusal, refusedOutcome } from '../refusals';
import {
  clearStartRecord,
  recordToSend,
  resolveAccepted,
  storedStart,
} from '../start-record';
import { hasArrived } from '../start-request';
import type {
  LastStart,
  StartOutcome,
  StartRecord,
  StartRequest,
  StoredStart,
} from '../start.types';
import { useStoredStart } from './use-stored-start';

type Sending = Pick<
  MutationState<StartOutcome, Error, StartRequest | StartRecord>,
  'variables' | 'status' | 'data'
>;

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

/** Starting is one action: a press sends the start once (STW-34). */
export function useStart(ownerTag: string, accountTag: string): Start {
  const router = useRouter();
  const client = useQueryClient();
  const stored = useStoredStart(accountTag);
  const sentRef = useRef(false);
  useEffect(() => {
    screensShown += 1;
    return () => {
      screensShown -= 1;
    };
  }, []);

  const mutationKey = startMutationKey(ownerTag);
  const sending = useMutation({
    mutationKey,
    mutationFn: (sent: StartRequest | StartRecord, { meta }) =>
      sendOnce(client, { ownerTag, accountTag }, sent, meta?.scope),
    onSuccess: async (outcome, _sent, _held, { meta }) => {
      // The answer resolved the record; an ended session reads nothing and moves nobody.
      if (meta?.scope.aborted) {
        return;
      }
      if (!hasArrived(outcome)) {
        return readStartersIfRefused(client, ownerTag, outcome);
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
    sending.mutate(sent, {
      onSettled: (outcome) => {
        // After one that arrived this screen sends no other before it navigates.
        sentRef.current = hasArrived(outcome);
        // This runs only while the form is shown: it tells the answer, and no other page does.
        const cache = client.getMutationCache();
        cache.findAll({ mutationKey, status: 'success' }).forEach((told) => {
          cache.remove(told);
        });
      },
    });
  };

  return {
    stored,
    last: toLastStart(sending),
    send: (request) => {
      // A new start never overwrites an unresolved record.
      if (storedStart(accountTag) === 'absent') {
        sendGuarded(request);
      }
    },
    sendAgain: () => {
      const recorded = storedStart(accountTag);
      if (typeof recorded !== 'string') {
        sendGuarded(recorded);
      }
    },
  };
}

/** What the window offered is out of date, so the starters are read again (STW-152). */
async function readStartersIfRefused(
  client: QueryClient,
  ownerTag: string,
  outcome: StartOutcome,
) {
  if (
    typeof outcome === 'object' &&
    'refused' in outcome &&
    outcome.refused === 'starter_unavailable'
  ) {
    const { queryKey } = startersOptions(ownerTag);
    // The window is closed, so nothing watches the list now.
    await client.invalidateQueries({ queryKey, refetchType: 'all' });
  }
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

const toLastStart = ({ variables, status, data }: Sending): LastStart | null =>
  variables
    ? {
        mode: variables.mode,
        profileId: variables.profile?.id,
        resent: 'clientKey' in variables,
        outcome: status === 'pending' ? 'sending' : (data ?? 'unknown'),
      }
    : null;

/**
 * The last start, where it was refused after its form was left (STW-77). TanStack keeps it for
 * five minutes from then.
 */
export function useRefusalLeftBehind(ownerTag: string) {
  const sending = useMutationState<Sending>({
    filters: { mutationKey: startMutationKey(ownerTag) },
  }).at(-1);
  const last = sending ? toLastStart(sending) : null;
  return last && typeof last.outcome === 'object' && 'refused' in last.outcome
    ? { ...last, outcome: last.outcome }
    : null;
}

/**
 * Sends a new start, or the recorded one again (STW-16). A lost answer is followed by one read by
 * client key, never an automatic resend. The scope does not cancel the request: its answer still
 * resolves the record (STW-19).
 */
async function sendOnce(
  client: QueryClient,
  /** The record is the account's; what is sent carries the session of the same page. */
  { ownerTag, accountTag }: { ownerTag: string; accountTag: string },
  sent: StartRequest | StartRecord,
  scope: AbortSignal | undefined,
): Promise<StartOutcome> {
  if (scope?.aborted) {
    return 'not_sent';
  }
  const record = recordToSend(accountTag, sent);
  if (!record) {
    return 'storage_unavailable';
  }
  const { clientKey } = record;
  try {
    await postStart(ownerTag, record);
  } catch (error) {
    if (isStartRefusal(error, 'clientKey' in sent)) {
      clearStartRecord(accountTag, clientKey);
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
  resolveAccepted(accountTag, clientKey);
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
