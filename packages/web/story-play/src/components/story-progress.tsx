'use client';

import { Button } from '@offscreen/design-system';
import type { StoryView } from '@offscreen/story-play/schemas';
import type { StreamConnection } from '../live/use-story-events';
import { phaseText } from '../story-text';
import type { Command } from '../use-command';

export interface StoryProgressProps {
  view: StoryView;
  command: Command;
  connection: StreamConnection | 'offline';
}

/** The connection, the phase the server reports and the state of the participant's request. */
export function StoryProgress({
  view,
  command,
  connection,
}: StoryProgressProps) {
  const { activeOperation, phase } = view;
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
      {phase !== 'failed' && phaseText(phase) && <p>{phaseText(phase)}</p>}
      {activeOperation?.acceptedOptionLabel && (
        <p>You chose: {activeOperation.acceptedOptionLabel}</p>
      )}
      {command.pointer && !command.sending && (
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
