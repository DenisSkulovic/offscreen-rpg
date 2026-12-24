'use client';
import { useCallback, useRef } from 'react';
import type { CommandBody } from './queries';
import { parseStored, pointerKey, readRaw } from './command-record';
import { useCheckCommand } from './use-check-command';
import { useCommandRecord } from './use-command-record';
import { useSendCommand } from './use-send-command';
import type { StoryView } from '@offscreen/story-play/schemas';

export interface UseCommandOptions {
  storyId: string;
  ownerTag: string;
  /** The story as read; a recorded command it shows as resolved is cleared. */
  view?: StoryView | undefined;
}

export function useCommand({ storyId, ownerTag, view }: UseCommandOptions) {
  const key = pointerKey(ownerTag, storyId);
  const record = useCommandRecord(key, view);
  const inFlightRef = useRef(false);

  const target = { storyId, ownerTag, recordKey: key };
  const submit = useSendCommand({
    ...target,
    onSettled: () => {
      inFlightRef.current = false;
    },
  });
  const check = useCheckCommand(target);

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
    pointer: record.pointer,
    unreadable: record.unreadable,
    sending: submit.isPending,
    checking: check.isPending,
    /** No paid control is enabled while a command is being sent or is unresolved. */
    blocked: submit.isPending || record.kept,
    notice:
      submit.data ??
      check.data ??
      (check.isError ? ('stillUnknown' as const) : null),
  };
}

export type Command = ReturnType<typeof useCommand>;
