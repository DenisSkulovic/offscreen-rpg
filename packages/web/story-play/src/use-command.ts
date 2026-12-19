'use client';
import { ApiError, isOwnerRefusal } from '@offscreen/web-http';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import { z } from 'zod';
import {
  type CommandBody,
  isStoryRefused,
  postCommand,
  storyKeys,
  type StorySnapshot,
  storyViewOptions,
} from './queries';
import { abortSignalOf } from './abort-signal-of';
import { pointerKey } from './command-record-key';
import {
  microusdSchema,
  type StoryView,
} from '@offscreen/story-play/renewal/schemas';

/**
 * A sent command whose outcome is not known yet: its kind, story, the passage and option it
 * names (a retry, the failed attempt) and the maximum sent. No token of the session.
 */
const pointerSchema = z.strictObject({
  storyId: z.string().min(1),
  command: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('choose'),
      passage: z.int().min(1),
      option: z.int().min(0),
      maximum: microusdSchema,
    }),
    z.strictObject({
      kind: z.literal('retry'),
      attemptId: z.string().min(1),
      maximum: microusdSchema,
    }),
  ]),
});

export type CommandPointer = z.infer<typeof pointerSchema>;

/*
 * `sessionStorage` is the store: a remount, a reload or a second screen of this tab sees the
 * same unresolved command.
 */
const listeners = new Set<() => void>();
const emit = () => {
  listeners.forEach((listener) => {
    listener();
  });
};
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** `undefined`: storage could not be read, which says nothing about what it holds. */
function readRaw(key: string): string | null | undefined {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return undefined;
  }
}

/** `unreadable` is not absence: the record is kept and nothing new may be sent. */
type Stored = CommandPointer | 'absent' | 'unreadable';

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

/** False when it cannot be kept: the command must then not be sent. */
function savePointer(key: string, pointer: CommandPointer): boolean {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(pointer));
  } catch {
    return false;
  }
  emit();
  return true;
}

/** If the removal fails the pointer stays, and controls stay disabled. */
function clearPointer(key: string) {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    return;
  }
  emit();
}

/**
 * Refusals the API publishes as made before any admission, each with its canonical status
 * (the HTTP contract). `outcome_uncertain` is not one: the outcome may exist.
 */
const PRE_ADMISSION_STATUS: ReadonlyMap<string, number> = new Map([
  ['invalid_input', 400],
  ['allowance_used_up', 402],
  ['live_writing_unavailable', 403],
  ['not_found', 404],
  ['already_chosen', 409],
  ['out_of_date', 409],
  ['maximum_changed', 409],
  ['not_retryable', 409],
  ['not_offered', 422],
  ['daily_steps_used_up', 429],
  ['writing_unavailable', 503],
  ['writer_busy', 503],
]);

const isDefinitive = (error: unknown): error is ApiError =>
  error instanceof ApiError &&
  PRE_ADMISSION_STATUS.get(error.code) === error.status;

export type NoticeCode =
  | 'maximumChanged'
  | 'allowanceUsedUp'
  | 'liveWritingUnavailable'
  | 'dailyStepsUsedUp'
  | 'writerUnavailable'
  | 'movedOn'
  | 'refused'
  | 'storageUnavailable'
  | 'stillUnknown';

/** What the screen says after a command; `maximum` and `until` are only what the server sent. */
export interface CommandNotice {
  code: NoticeCode;
  maximum?: string;
  until?: string;
}

const NOTICE_OF_CODE: Record<string, NoticeCode> = {
  maximum_changed: 'maximumChanged',
  allowance_used_up: 'allowanceUsedUp',
  live_writing_unavailable: 'liveWritingUnavailable',
  daily_steps_used_up: 'dailyStepsUsedUp',
  writing_unavailable: 'writerUnavailable',
  writer_busy: 'writerUnavailable',
  already_chosen: 'movedOn',
  out_of_date: 'movedOn',
  not_retryable: 'movedOn',
  not_found: 'movedOn',
};

/** The refusal's notice, carrying only the maximum or time the server sent. */
function refusalNotice({ code, problem }: ApiError): CommandNotice {
  const { maximum, until } = problem ?? {};
  return {
    code: NOTICE_OF_CODE[code] ?? 'refused',
    ...(code === 'maximum_changed' &&
      typeof maximum === 'string' && { maximum }),
    ...(code === 'daily_steps_used_up' &&
      typeof until === 'string' && { until }),
  };
}

/**
 * Whether the story view shows what the recorded command asked for: a continuation of its
 * passage (it was admitted), another choice or a later passage (the story moved on). A view
 * that shows none of it proves nothing.
 */
export function isResolved(view: StoryView, pointer: CommandPointer): boolean {
  const { command } = pointer;
  if (command.kind === 'choose') {
    const { passage } = view;
    if (!passage || passage.number < command.passage) {
      return false;
    }
    return (
      passage.number > command.passage ||
      view.continuation !== null ||
      passage.chosen !== undefined
    );
  }
  const { continuation } = view;
  return (
    continuation?.state !== 'failed' ||
    continuation.retry.attemptId !== command.attemptId
  );
}

const resolvedBy = (
  snapshot: StorySnapshot | undefined,
  pointer: CommandPointer,
) => snapshot?.kind === 'story' && isResolved(snapshot.view, pointer);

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
