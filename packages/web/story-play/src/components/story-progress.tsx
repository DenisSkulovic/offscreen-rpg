'use client';

import { Alert, AlertTitle, Button } from '@offscreen/design-system';
import { useId } from 'react';
import type { Command } from '../hooks/use-command';
import type { StreamConnection } from '../hooks/use-story-events';
import {
  againAfter,
  noticeText,
  OFFLINE_TEXT,
  UNSAVED_TEXT,
} from '../story-text';

interface StoryProgressProps {
  command: Command;
  connection: StreamConnection;
  /** A Story Prompt is changed and not saved, so nothing is sent again (SPW-98). */
  isHeld?: boolean;
}

/** The connection, and what became of the participant's own request. */
export function StoryProgress({
  command,
  connection,
  isHeld = false,
}: StoryProgressProps) {
  const { status, notice, pressed } = command;
  return (
    <>
      {notice && (
        <Alert role="alert">
          <AlertTitle>{noticeText(notice, againAfter(pressed))}</AlertTitle>
        </Alert>
      )}
      {status === 'unreadable' && (
        <Alert role="alert">
          <AlertTitle>
            This tab cannot read its record of an earlier request, so nothing
            can be sent from it. Allow site storage, or close this tab and open
            the story in a new one.
          </AlertTitle>
        </Alert>
      )}
      {status === 'sending' && <p>Sending your request…</p>}
      {(status === 'unconfirmed' ||
        status === 'checking' ||
        status === 'resending') && (
        <Unconfirmed command={command} isHeld={isHeld} />
      )}
      {connection === 'offline' && <p>{OFFLINE_TEXT}</p>}
      {connection === 'unavailable' && (
        <p>Live updates are unavailable. Progress may be out of date.</p>
      )}
    </>
  );
}

/** A sent command of which nobody knows whether it arrived, with the two ways on. */
function Unconfirmed({
  command: { status, checkStatus, sendAgain },
  isHeld,
}: {
  command: Command;
  isHeld: boolean;
}) {
  const reasonId = useId();
  return (
    <section aria-label="Unconfirmed request" className="space-y-2">
      <p>
        Your last request is not confirmed yet. Sending it again cannot start it
        twice.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          pending={status === 'checking'}
          disabled={status === 'resending'}
          onClick={checkStatus}
        >
          Check status
        </Button>
        <Button
          variant="outline"
          pending={status === 'resending'}
          disabled={isHeld || status === 'checking'}
          focusableWhenDisabled={isHeld}
          aria-describedby={isHeld ? reasonId : undefined}
          onClick={sendAgain}
        >
          Send it again
        </Button>
      </div>
      {isHeld && <p id={reasonId}>{UNSAVED_TEXT}</p>}
    </section>
  );
}
