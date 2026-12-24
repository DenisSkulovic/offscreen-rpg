'use client';

import type { StoryView } from '@offscreen/story-play/schemas';
import { useRef } from 'react';
import {
  commandRecordKey,
  type CommandStatus,
  commandStatus,
  parseCommandRecord,
  readRawCommandRecord,
} from '../command-record';
import type { CommandBody } from '../queries';
import type { NoticeCode } from '../refusals';
import { useCheckCommand } from './use-check-command';
import { useCommandRecord } from './use-command-record';
import { useSendCommand } from './use-send-command';

interface UseCommandOptions {
  storyId: string;
  ownerTag: string;
  /** The story as read; a recorded command it shows as resolved is cleared. */
  view?: StoryView | undefined;
}

export interface Command {
  /** No paid control is enabled unless it is `idle`. */
  status: CommandStatus;
  /** The command being sent, so that the control that was pressed can show it. */
  sent: CommandBody | null;
  /** What the last send or check left to say. */
  notice: NoticeCode | null;
  send: (command: CommandBody) => void;
  checkStatus: () => void;
}

/** The participant's choice or retry: one at a time, never sent again by itself (SPW-8). */
export function useCommand({
  storyId,
  ownerTag,
  view,
}: UseCommandOptions): Command {
  const key = commandRecordKey(ownerTag, storyId);
  const stored = useCommandRecord(ownerTag, storyId, view);
  const inFlightRef = useRef(false);
  const submit = useSendCommand({
    storyId,
    ownerTag,
    onSettled: () => {
      inFlightRef.current = false;
    },
  });
  const check = useCheckCommand({ storyId, ownerTag });

  return {
    status: commandStatus({
      stored,
      isSending: submit.isPending,
      isChecking: check.isPending,
    }),
    sent: submit.isPending ? submit.variables : null,
    notice:
      submit.data ?? check.data ?? (check.isError ? 'stillUnknown' : null),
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
