'use client';

import { Button } from '@offscreen/design-system';
import type { StreamConnection } from '../hooks/use-story-events';
import type { Command } from '../hooks/use-command';

export interface StoryProgressProps {
  command: Command;
  connection: StreamConnection;
}

/** The connection and the state of the participant's own request. */
export function StoryProgress({ command, connection }: StoryProgressProps) {
  return (
    <>
      {connection === 'offline' && (
        <p>
          You are offline. Nothing in the story changed because of this; the
          page updates when you reconnect.
        </p>
      )}
      {connection === 'unavailable' && (
        <p>Live updates are unavailable. Progress may be out of date.</p>
      )}
      {command.record && !command.sending && (
        <section aria-label="Unconfirmed request" className="space-y-2">
          <p>Your last request is not confirmed yet.</p>
          <Button disabled={command.checking} onClick={command.checkStatus}>
            Check status
          </Button>
        </section>
      )}
      {command.sending && <p>Sending your request…</p>}
    </>
  );
}
