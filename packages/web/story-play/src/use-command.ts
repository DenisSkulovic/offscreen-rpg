'use client';
import { isOwnerRefusal } from '@offscreen/web-http';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import {
  type CommandBody,
  isStoryRefused,
  postCommand,
  storyKeys,
  type StorySnapshot,
  storyViewOptions,
} from './queries';
import { abortSignalOf } from './abort-signal-of';
import {
  clearPointer,
  type CommandPointer,
  parseStored,
  pointerKey,
  readRaw,
  savePointer,
  subscribe,
} from './command-record';
import { isResolved, resolvedBy } from './command-resolution';
import { type CommandNotice, isDefinitive, refusalNotice } from './refusals';
import type { StoryView } from '@offscreen/story-play/schemas';

export interface UseCommandOptions {
  storyId: string;
  ownerTag: string;
  /** The story as read; a recorded command it shows as resolved is cleared. */
  view?: StoryView | undefined;
}

export function useCommand({ storyId, ownerTag, view }: UseCommandOptions) {
  const client = useQueryClient();
  const key = pointerKey(ownerTag, storyId);
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(key),
    () => null,
  );
  const stored = useMemo(() => parseStored(raw), [raw]);
  const pointer = typeof stored === 'string' ? null : stored;
  const inFlightRef = useRef(false);

  const refresh = () =>
    client.invalidateQueries({ queryKey: storyKeys.story(ownerTag, storyId) });
  const snapshot = () =>
    client.getQueryData<StorySnapshot>(storyKeys.story(ownerTag, storyId));

  const resolvedNow = pointer && view ? isResolved(view, pointer) : false;
  useEffect(() => {
    if (resolvedNow) {
      clearPointer(key);
    }
  }, [resolvedNow, key]);

  // Each refresh is awaited, so the controls stay disabled until the story is read again.
  const submit = useMutation({
    // Never paused and replayed later: no offline queue. `retry` alone does not stop that.
    networkMode: 'always',
    retry: false,
    mutationFn: async (
      command: CommandBody,
      { meta },
    ): Promise<CommandNotice | null> => {
      // Aborted once the session scope is known to be over.
      const scope = abortSignalOf(meta?.scope);
      if (scope?.aborted) {
        return null;
      }
      if (isStoryRefused(client, ownerTag, storyId)) {
        return { code: 'refused' };
      }
      // Another screen of this tab may have sent a command meanwhile.
      if (readRaw(key) !== null) {
        return null;
      }
      const recorded = { storyId, command };
      if (!savePointer(key, recorded)) {
        return { code: 'storageUnavailable' };
      }
      try {
        await postCommand(ownerTag, storyId, command);
      } catch (error) {
        if (isDefinitive(error)) {
          clearPointer(key);
          await refresh();
          return refusalNotice(error);
        }
        if (isOwnerRefusal(error)) {
          throw error;
        }
        // Unknown under a dead scope: the record stays for a later authorized check.
        if (scope?.aborted) {
          return null;
        }
        // The command may have committed: one story read, never a resend.
        await refresh().catch(() => undefined);
        if (resolvedBy(snapshot(), recorded)) {
          clearPointer(key);
          return null;
        }
        return { code: 'stillUnknown' };
      }
      clearPointer(key);
      await refresh();
      return null;
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const check = useMutation({
    // A check is the player's click, never a reconnect replay.
    networkMode: 'always',
    retry: false,
    mutationFn: async (
      pending: CommandPointer,
    ): Promise<CommandNotice | null> => {
      const options = storyViewOptions(ownerTag, storyId);
      // A story read issued now, never one already under way.
      await client.cancelQueries({ queryKey: options.queryKey });
      const read = await client.query({ ...options, staleTime: 0 });
      if (resolvedBy(read, pending)) {
        clearPointer(key);
        return null;
      }
      return { code: 'stillUnknown' };
    },
  });

  const { mutate: sendCommand, reset: resetSubmit } = submit;
  const { mutate: sendCheck, reset: resetCheck } = check;

  const send = useCallback(
    (command: CommandBody) => {
      // Synchronous guards: pending state alone lets a double click through.
      if (inFlightRef.current || readRaw(key) !== null) {
        return;
      }
      inFlightRef.current = true;
      resetCheck();
      sendCommand(command);
    },
    [key, resetCheck, sendCommand],
  );

  const checkStatus = useCallback(() => {
    const pending = parseStored(readRaw(key));
    if (typeof pending === 'string') {
      return;
    }
    resetSubmit();
    sendCheck(pending);
  }, [key, resetSubmit, sendCheck]);

  return {
    send,
    checkStatus,
    pointer,
    unreadable: stored === 'unreadable',
    sending: submit.isPending,
    checking: check.isPending,
    /** No paid control is enabled while a command is being sent or is unresolved. */
    blocked: submit.isPending || stored !== 'absent',
    notice:
      submit.data ??
      check.data ??
      (check.isError ? { code: 'stillUnknown' as const } : null),
  };
}

export type Command = ReturnType<typeof useCommand>;
