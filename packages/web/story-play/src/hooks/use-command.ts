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
  /** Sends the unconfirmed command once more, unchanged; it can start only once (SPW-59). */
  sendAgain: () => void;
}

/** The participant's choice or retry: one at a time, never sent again by itself (SPW-8, SPW-59). */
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

  const notice = check.isError
    ? 'stillUnknown'
    : (submit.data?.notice ?? check.data ?? null);
  // Any read of the story may have settled the doubt, or changed what a refusal was about.
  const isStillTrue =
    notice === 'stillUnknown'
      ? typeof stored === 'object'
      : submit.data?.position === positionOf(story);

  return {
    status: commandStatus({
      stored,
      isSending: submit.isPending,
      isResending: submit.variables?.again === true,
      isChecking: check.isPending,
    }),
    pressed: submit.variables ?? null,
    notice: isStillTrue ? notice : null,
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
      if (inFlightRef.current || typeof pending === 'string') {
        return;
      }
      submit.reset();
      check.mutate(pending);
    },
    sendAgain: () => {
      const pending = parseCommandRecord(readRawCommandRecord(key));
      if (inFlightRef.current || typeof pending === 'string') {
        return;
      }
      inFlightRef.current = true;
      check.reset();
      submit.mutate({ ...pending.command, again: true });
    },
  };
}
