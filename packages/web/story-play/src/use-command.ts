'use client';
import { isOwnerRefusal } from '@offscreen/authn-web';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import {
  commandQuoteSchema,
  commandReceiptSchema,
  type CommandQuoteResponse,
  quoteTokenSchema,
} from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import { z } from 'zod';
import {
  getOperation,
  isStoryRefused,
  putCommand,
  type QuoteTuple,
  requestQuote,
  storyKeys,
  type StorySnapshot,
  storyViewOptions,
} from './queries';
import { pointerKey } from './command-record-key';

/**
 * A sent command whose outcome is not known yet: its identity, its kind and tuple (the
 * request its quote was bound to), its story and its quote. No token of the session.
 */
const pointerSchema = z.strictObject({
  operationId: z.string().min(1).max(128),
  storyId: z.string().min(1),
  quoteToken: quoteTokenSchema,
  request: z.custom<QuoteTuple>(
    (value) =>
      typeof value === 'object' &&
      value !== null &&
      commandQuoteSchema.safeParse({ ...value, commandKey: 'stored' }).success,
  ),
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
function clearPointer(key: string, operationId: string) {
  const stored = parseStored(readRaw(key));
  if (typeof stored === 'string' || stored.operationId !== operationId) {
    return;
  }
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    return;
  }
  emit();
}

/**
 * Refusals the owner guarantees happened before any admission (FSX §4.1).
 * The status is the canonical pair; a matching code on another status is not definitive.
 */
const PRE_ADMISSION_STATUS: ReadonlyMap<string, number> = new Map([
  ['invalid_request', 400],
  ['insufficient_allowance', 402],
  ['forbidden', 403],
  ['invalid_origin', 403],
  ['selection_stale', 409],
  ['decision_superseded', 409],
  ['not_initialized', 409],
  ['quote_expired', 409],
  ['quote_invalid', 409],
  ['retry_not_eligible', 409],
  ['body_too_large', 413],
  ['unsupported_media_type', 415],
  ['premise_too_long', 422],
  ['too_many_references', 422],
  ['invalid_selection', 422],
  ['copy_first', 422],
  ['web_owner_required', 428],
]);

const isDefinitive = (error: unknown): error is ApiError =>
  error instanceof ApiError &&
  PRE_ADMISSION_STATUS.get(error.code) === error.status;

export type CommandNotice =
  | 'capChanged'
  | 'storageUnavailable'
  | 'quoteUnavailable'
  | 'insufficientAllowance'
  | 'movedOn'
  | 'quoteExpired'
  | 'refused'
  | 'stillUnknown'
  | 'notRecorded'
  | 'notAdmitted';

function refusalNotice(code: string): CommandNotice {
  if (code === 'insufficient_allowance') {
    return 'insufficientAllowance';
  }
  if (code === 'quote_expired') {
    return 'quoteExpired';
  }
  if (
    code === 'decision_superseded' ||
    code === 'selection_stale' ||
    code === 'not_initialized' ||
    code === 'retry_not_eligible'
  ) {
    return 'movedOn';
  }
  return 'refused';
}

/** Whether the story no longer allows the pointed command to be admitted. */
function isOutdated(snapshot: StorySnapshot, request: QuoteTuple): boolean {
  if (snapshot.kind !== 'story') {
    return false;
  }
  const { actions, activeOperation, phase } = snapshot.view;
  switch (request.purpose) {
    case 'decision':
      return (
        actions.choose?.expectedPublicationId !==
        request.tuple.expectedPublicationId
      );
    case 'opening-start':
      return (
        actions.reviewOpeningCost?.expectedFoundationId !==
        request.tuple.expectedFoundationId
      );
    case 'retry': {
      // A missing offer can be temporary, so only a later attempt or a publication counts.
      const attempt =
        actions.retry?.expectedAttemptId ?? activeOperation?.attemptId;
      return attempt === undefined
        ? phase === 'completed'
        : attempt !== request.tuple.expectedAttemptId;
    }
  }
}

export interface CommandInput {
  request: QuoteTuple;
  /** The maximum the clicked control showed, in micro-USD. */
  shownTotal: string;
}

export interface UseCommandOptions {
  storyId: string;
  ownerTag: string;
}

export function useCommand({ storyId, ownerTag }: UseCommandOptions) {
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
    client.invalidateQueries({
      queryKey: storyKeys.story(ownerTag, storyId),
    });

  // Each refresh is awaited, so the controls stay disabled until the story is read again.
  const submit = useMutation({
    // Never paused and replayed later: no offline queue (FSX §5.1). retry alone does not.
    networkMode: 'always',
    retry: false,
    mutationFn: async (
      { request, shownTotal }: CommandInput,
      { meta },
    ): Promise<CommandNotice | null> => {
      // Aborted once the session scope is known to be over.
      const scope = meta?.scope as AbortSignal | undefined;
      let quote: CommandQuoteResponse;
      try {
        quote = await requestQuote(ownerTag, storyId, request);
      } catch (error) {
        if (isOwnerRefusal(error)) {
          throw error;
        }
        await refresh();
        return isDefinitive(error)
          ? refusalNotice(error.code)
          : 'quoteUnavailable';
      }
      // Last point before an effect; nothing below awaits until the PUT is issued.
      if (scope?.aborted) {
        return null;
      }
      if (isStoryRefused(client, ownerTag, storyId)) {
        return 'refused';
      }
      // Another screen of this tab may have sent a command while this quote was read.
      if (readRaw(key) !== null) {
        return null;
      }
      // A higher maximum than the one clicked needs its own click.
      if (BigInt(quote.total) > BigInt(shownTotal)) {
        client.setQueryData(storyKeys.quote(ownerTag, storyId, request), quote);
        return 'capChanged';
      }
      const operationId = quote.commandKey;
      const saved = savePointer(key, {
        operationId,
        storyId,
        quoteToken: quote.quoteToken,
        request,
      });
      if (!saved) {
        return 'storageUnavailable';
      }
      try {
        await putCommand(
          ownerTag,
          storyId,
          request.purpose,
          operationId,
          { quoteToken: quote.quoteToken, ...request.tuple },
          commandReceiptSchema,
        );
      } catch (error) {
        if (isDefinitive(error)) {
          clearPointer(key, operationId);
          await refresh();
          return refusalNotice(error.code);
        }
        if (isOwnerRefusal(error)) {
          throw error;
        }
        // Unknown under a dead scope: the pointer stays for a later authorized check.
        if (scope?.aborted) {
          return null;
        }
        // The command may have committed: one status read, never a resend.
        try {
          await getOperation(ownerTag, storyId, operationId);
        } catch (statusError) {
          if (isOwnerRefusal(statusError)) {
            throw statusError;
          }
          await refresh();
          return 'stillUnknown';
        }
      }
      clearPointer(key, operationId);
      await refresh();
      return null;
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const check = useMutation({
    // A status check is the player's click, never a reconnect replay (FSX §5.1).
    networkMode: 'always',
    retry: false,
    mutationFn: async (
      pending: CommandPointer,
    ): Promise<CommandNotice | null> => {
      const lookUp = async () => {
        try {
          await getOperation(
            ownerTag,
            storyId,
            pending.operationId,
            pending.quoteToken,
          );
          return 'found';
        } catch (error) {
          if (isOwnerRefusal(error)) {
            throw error;
          }
          if (!(error instanceof ApiError && error.status === 404)) {
            return 'unknown';
          }
          // Only this code proves non-admission; any other 404 says no receipt now.
          return error.code === 'command_not_admitted'
            ? 'notAdmitted'
            : 'no_receipt';
        }
      };
      let status = await lookUp();
      if (status === 'no_receipt') {
        const options = storyViewOptions(ownerTag, storyId);
        // A story read issued after the status read, never one already under way.
        await client.cancelQueries({ queryKey: options.queryKey });
        const snapshot = await client.query({ ...options, staleTime: 0 });
        if (!isOutdated(snapshot, pending.request)) {
          return 'stillUnknown';
        }
        // This command may be what moved the story, so ask again before saying otherwise.
        status = await lookUp();
        if (status === 'no_receipt') {
          clearPointer(key, pending.operationId);
          return 'notRecorded';
        }
      }
      if (status === 'unknown') {
        return 'stillUnknown';
      }
      clearPointer(key, pending.operationId);
      await refresh();
      return status === 'found' ? null : 'notAdmitted';
    },
  });

  const { mutate: sendCommand, reset: resetSubmit } = submit;
  const { mutate: sendCheck, reset: resetCheck } = check;

  const send = useCallback(
    (input: CommandInput) => {
      // Synchronous guards: pending state alone lets a double click through.
      if (inFlightRef.current || readRaw(key) !== null) {
        return;
      }
      inFlightRef.current = true;
      resetCheck();
      sendCommand(input);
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

  /** The story's own receipt of the pointed command resolves it. */
  const acknowledge = useCallback(
    (operationId: string) => {
      clearPointer(key, operationId);
    },
    [key],
  );

  return {
    send,
    checkStatus,
    acknowledge,
    pointer,
    unreadable: stored === 'unreadable',
    sending: submit.isPending,
    checking: check.isPending,
    /** No paid control is enabled while a command is being sent or is unresolved. */
    blocked: submit.isPending || stored !== 'absent',
    notice:
      submit.data ??
      check.data ??
      (check.isError ? ('stillUnknown' as const) : null),
  };
}

export type Command = ReturnType<typeof useCommand>;
