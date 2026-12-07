'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import {
  commandReceiptSchema,
  type CommandQuoteResponse,
} from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import {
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
  if (!raw) {
    return null;
  }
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
  if (parsePointer(readRaw(key))?.operationId !== operationId) {
    return;
  }
  window.sessionStorage.removeItem(key);
  emit();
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
  selection_stale: 409,
  decision_superseded: 409,
  not_initialized: 409,
  quote_expired: 409,
  quote_invalid: 409,
  retry_not_eligible: 409,
  body_too_large: 413,
  unsupported_media_type: 415,
  premise_too_long: 422,
  too_many_references: 422,
  invalid_selection: 422,
  copy_first: 422,
  web_owner_required: 428,
} as const;

const isDefinitive = (error: unknown): error is ApiError => {
  if (!(error instanceof ApiError)) {
    return false;
  }
  const expected =
    PRE_ADMISSION_STATUS[error.code as keyof typeof PRE_ADMISSION_STATUS];
  return expected === error.status;
};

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
  if (code === 'insufficient_allowance') {
    return code;
  }
  if (code === 'quote_expired') {
    return code;
  }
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
    // Never paused and replayed later: no offline queue (FSX §5.1). retry alone does not.
    networkMode: 'always',
    retry: false,
    mutationFn: async ({
      request,
      shownTotal,
    }: CommandInput): Promise<CommandNotice | null> => {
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
          : 'quote_unavailable';
      }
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
      if (!saved) {
        return 'storage_unavailable';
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
        // The command may have committed: one status read, never a resend.
        try {
          await getOperation(ownerTag, storyId, operationId);
        } catch (statusError) {
          if (isOwnerRefusal(statusError)) {
            throw statusError;
          }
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
    // A status check is the player's click, never a reconnect replay (FSX §5.1).
    networkMode: 'always',
    retry: false,
    mutationFn: async (
      pending: CommandPointer,
    ): Promise<CommandNotice | null> => {
      let found = true;
      try {
        await getOperation(ownerTag, storyId, pending.operationId);
      } catch (error) {
        if (isOwnerRefusal(error)) {
          throw error;
        }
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
      if (!isOutdated(snapshot, pending.request)) {
        return 'still_unknown';
      }
      clearPointer(key, pending.operationId);
      return 'not_recorded';
    },
  });

  const { mutate: sendCommand, reset: resetSubmit } = submit;
  const { mutate: sendCheck, reset: resetCheck } = check;

  const send = useCallback(
    (input: CommandInput) => {
      // Synchronous guards: pending state alone lets a double click through.
      if (inFlight.current || readRaw(key) !== null) {
        return;
      }
      inFlight.current = true;
      resetCheck();
      sendCommand(input);
    },
    [key, resetCheck, sendCommand],
  );

  const checkStatus = useCallback(() => {
    const pending = parsePointer(readRaw(key));
    if (!pending) {
      return;
    }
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
