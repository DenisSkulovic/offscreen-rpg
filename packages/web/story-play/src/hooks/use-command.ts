'use client';

import { useRef } from 'react';
import {
  commandRecordKey,
  type CommandStatus,
  commandStatus,
  parseCommandRecord,
  readRawCommandRecord,
} from '../command-record';
import { positionOf } from '../command-resolution';
import type { CommandBody, StorySnapshot } from '../queries';
import type { NoticeCode } from '../refusals';
import { useCheckCommand } from './use-check-command';
import { useCommandRecord } from './use-command-record';
import { useSendCommand } from './use-send-command';

interface UseCommandOptions {
  storyId: string;
  ownerTag: string;
  /** The story as read; a recorded command it shows as resolved is cleared. */
  story?: StorySnapshot | undefined;
}

export interface Command {
  /** No paid control is enabled unless it is `idle`. */
  status: CommandStatus;
  /** The last command pressed on this screen, so that its control shows it and keeps the focus. */
  pressed: CommandBody | null;
  /** What the last send or check left to say, while it is still true. */
  notice: NoticeCode | null;
  send: (command: CommandBody) => void;
  checkStatus: () => void;
}

/** The participant's choice or retry: one at a time, never sent again by itself (SPW-8). */
export function useCommand({
  storyId,
  ownerTag,
  story,
}: UseCommandOptions): Command {
  const key = commandRecordKey(ownerTag, storyId);
  const stored = useCommandRecord(ownerTag, storyId, story);
  const inFlightRef = useRef(false);
  const submit = useSendCommand({
    storyId,
    ownerTag,
    onSettled: () => {
      inFlightRef.current = false;
    },
  });
  const check = useCheckCommand({ storyId, ownerTag });

  const isUnknown =
    submit.data?.notice === 'stillUnknown' ||
    check.data === 'stillUnknown' ||
    check.isError;
  const refusal =
    submit.data?.position === positionOf(story) ? submit.data?.notice : null;
  // Any read of the story may resolve the record, and with it the doubt.
  const doubt = typeof stored === 'object' ? 'stillUnknown' : null;

  return {
    status: commandStatus({
      stored,
      isSending: submit.isPending,
      isChecking: check.isPending,
    }),
    pressed: submit.variables ?? null,
    notice: isUnknown ? doubt : (refusal ?? null),
    send: (command) => {
      // Synchronous guards: pending state alone lets a double click through.
      if (inFlightRef.current || readRawCommandRecord(key) !== null) {
        return;
      }
      inFlightRef.current = true;
      check.reset();
      submit.mutate(command);
    },
    checkStatus: () => {
      const pending = parseCommandRecord(readRawCommandRecord(key));
      if (typeof pending === 'string') {
        return;
      }
      submit.reset();
      check.mutate(pending);
    },
  };
}
