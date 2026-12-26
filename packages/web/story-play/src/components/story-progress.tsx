'use client';

import { Alert, AlertTitle, Button } from '@offscreen/design-system';
import type { Command } from '../hooks/use-command';
import type { StreamConnection } from '../hooks/use-story-events';
import { noticeText } from '../story-text';

interface StoryProgressProps {
  command: Command;
  connection: StreamConnection;
}

/** The connection, and what became of the participant's own request. */
export function StoryProgress({ command, connection }: StoryProgressProps) {
  const { status, notice, checkStatus, sendAgain } = command;
  return (
    <>
      {notice && (
        <Alert role="alert">
          <AlertTitle>{noticeText(notice)}</AlertTitle>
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
        <section aria-label="Unconfirmed request" className="space-y-2">
          <p>
            Your last request is not confirmed yet. Sending it again cannot
            start it twice.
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
              disabled={status === 'checking'}
              onClick={sendAgain}
            >
              Send it again
            </Button>
          </div>
        </section>
      )}
      {connection === 'offline' && (
        <p>
          You are offline. Nothing in the story changed because of this; the
          page updates when you reconnect.
        </p>
      )}
      {connection === 'unavailable' && (
        <p>Live updates are unavailable. Progress may be out of date.</p>
      )}
    </>
  );
}
