'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import {
  commandReceiptSchema,
  type CommandQuoteResponse,
} from '@offscreen/story-play/schemas';
import {
  ApiError,
  getOperation,
  isOwnerRefusal,
  putCommand,
  type QuoteTuple,
  requestQuote,
  storyKeys,
  type StorySnapshot,
  storyViewOptions,
} from './queries';

/** A sent command whose outcome is not known yet (FSX §5.1). No token of the session. */
export type CommandPointer = {
  kind: QuoteTuple['purpose'];
  operationId: string;
  storyId: string;
  initiatingUserId: string;
  createdAt: string;
  request: QuoteTuple;
  quoteToken: string;
};

/*
 * `sessionStorage` is the store: a remount, a reload or a second screen of this tab sees the
 * same unresolved command.
 */
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const pointerKey = (userId: string, storyId: string) =>
  `offscreen.command.${userId}.${storyId}`;

function readRaw(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function parsePointer(raw: string | null): CommandPointer | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CommandPointer;
  } catch {
    return null;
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

function clearPointer(key: string, operationId: string) {
  if (parsePointer(readRaw(key))?.operationId !== operationId) return;
  window.sessionStorage.removeItem(key);
  emit();
}

/** Refusals the owner guarantees happened before any admission (FSX §4.1). */
const PRE_ADMISSION_REFUSALS = new Set([
  'invalid_request',
  'insufficient_allowance',
  'forbidden',
  'invalid_origin',
  'selection_stale',
  'decision_superseded',
  'not_initialized',
  'quote_expired',
  'retry_not_eligible',
  'body_too_large',
  'unsupported_media_type',
  'web_owner_required',
  'quote_invalid',
  'invalid_selection',
  'copy_first',
  'premise_too_long',
  'too_many_references',
]);

const isDefinitive = (error: unknown): error is ApiError =>
  error instanceof ApiError &&
  error.status >= 400 &&
  error.status < 500 &&
  PRE_ADMISSION_REFUSALS.has(error.code);

export type CommandNotice =
  | 'cap_changed'
  | 'storage_unavailable'
  | 'quote_unavailable'
  | 'insufficient_allowance'
  | 'moved_on'
  | 'quote_expired'
  | 'refused'
  | 'still_unknown'
  | 'not_recorded';

function refusalNotice(code: string): CommandNotice {
  if (code === 'insufficient_allowance') return code;
  if (code === 'quote_expired') return code;
  if (
    code === 'decision_superseded' ||
    code === 'selection_stale' ||
    code === 'not_initialized' ||
    code === 'retry_not_eligible'
  ) {
    return 'moved_on';
  }
  return 'refused';
}

/** Whether the story no longer allows the pointed command to be admitted. */
function isOutdated(snapshot: StorySnapshot, request: QuoteTuple): boolean {
  if (snapshot.kind !== 'story') return false;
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

export type CommandInput = {
  request: QuoteTuple;
  /** The maximum the clicked control showed, in micro-USD. */
  shownTotal: string;
};

export type UseCommandOptions = {
  storyId: string;
  userId: string;
  ownerTag: string;
};

export function useCommand({ storyId, userId, ownerTag }: UseCommandOptions) {
  const client = useQueryClient();
  const key = pointerKey(userId, storyId);
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(key),
    () => null,
  );
  const pointer = useMemo(() => parsePointer(raw), [raw]);
  const inFlight = useRef(false);

  const refresh = () =>
    client.invalidateQueries({
      queryKey: storyKeys.story(ownerTag, storyId),
    });

  // Each refresh is awaited, so the controls stay disabled until the story is read again.
  const submit = useMutation({
    mutationFn: async (
      { request, shownTotal }: CommandInput,
      { meta },
    ): Promise<CommandNotice | null> => {
      const scope = meta?.scope as AbortSignal | undefined;
      let quote: CommandQuoteResponse;
      try {
        quote = await requestQuote(ownerTag, storyId, request);
      } catch (error) {
        if (isOwnerRefusal(error)) throw error;
        await refresh();
        return isDefinitive(error)
          ? refusalNotice(error.code)
          : 'quote_unavailable';
      }
      // Last point before an effect; nothing below awaits until the PUT is issued.
      if (scope?.aborted) return null;
      const story = client.getQueryData<StorySnapshot>(
        storyKeys.story(ownerTag, storyId),
      );
      if (story?.kind === 'refused') return 'refused';
      // Another screen of this tab may have sent a command while this quote was read.
      if (readRaw(key) !== null) return null;
      // A higher maximum than the one clicked needs its own click.
      if (BigInt(quote.total) > BigInt(shownTotal)) {
        client.setQueryData(storyKeys.quote(ownerTag, storyId, request), quote);
        return 'cap_changed';
      }
      const operationId = quote.commandKey;
      const saved = savePointer(key, {
        kind: request.purpose,
        operationId,
        storyId,
        initiatingUserId: userId,
        createdAt: new Date().toISOString(),
        request,
        quoteToken: quote.quoteToken,
      });
      if (!saved) return 'storage_unavailable';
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
        if (isOwnerRefusal(error)) throw error;
        // Unknown under a dead scope: the pointer stays for a later authorized check.
        if (scope?.aborted) return null;
        // The command may have committed: one status read, never a resend.
        try {
          await getOperation(ownerTag, storyId, operationId);
        } catch (statusError) {
          if (isOwnerRefusal(statusError)) throw statusError;
          await refresh();
          return 'still_unknown';
        }
      }
      clearPointer(key, operationId);
      await refresh();
      return null;
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });

  const check = useMutation({
    mutationFn: async (
      pending: CommandPointer,
    ): Promise<CommandNotice | null> => {
      let found = true;
      try {
        await getOperation(ownerTag, storyId, pending.operationId);
      } catch (error) {
        if (isOwnerRefusal(error)) throw error;
        // Only a 404 says there is no receipt now; anything else says nothing.
        if (!(error instanceof ApiError && error.status === 404)) {
          return 'still_unknown';
        }
        found = false;
      }
      if (found) {
        clearPointer(key, pending.operationId);
        await refresh();
        return null;
      }
      const options = storyViewOptions(ownerTag, storyId);
      // A story read issued after the status read, never one already under way.
      await client.cancelQueries({ queryKey: options.queryKey });
      const snapshot = await client.fetchQuery({ ...options, staleTime: 0 });
      if (!isOutdated(snapshot, pending.request)) return 'still_unknown';
      clearPointer(key, pending.operationId);
      return 'not_recorded';
    },
  });

  const { mutate: sendCommand, reset: resetSubmit } = submit;
  const { mutate: sendCheck, reset: resetCheck } = check;

  const send = useCallback(
    (input: CommandInput) => {
      // Synchronous guards: pending state alone lets a double click through.
      if (inFlight.current || readRaw(key) !== null) return;
      inFlight.current = true;
      resetCheck();
      sendCommand(input);
    },
    [key, resetCheck, sendCommand],
  );

  const checkStatus = useCallback(() => {
    const pending = parsePointer(readRaw(key));
    if (!pending) return;
    resetSubmit();
    sendCheck(pending);
  }, [key, resetSubmit, sendCheck]);

  /** The story's own receipt of the pointed command resolves it. */
  const acknowledge = useCallback(
    (operationId: string) => clearPointer(key, operationId),
    [key],
  );

  return {
    send,
    checkStatus,
    acknowledge,
    pointer,
    sending: submit.isPending,
    checking: check.isPending,
    /** No paid control is enabled while a command is being sent or is unresolved. */
    blocked: submit.isPending || pointer !== null,
    notice:
      submit.data ??
      check.data ??
      (check.isError ? ('still_unknown' as const) : null),
  };
}

export type Command = ReturnType<typeof useCommand>;
