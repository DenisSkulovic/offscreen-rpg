'use client';

import { Alert, AlertDescription, Button } from '@offscreen/design-system';
import type { StoryView } from '@offscreen/story-play/schemas';
import { NOTICES, phaseText } from '../story-text';
import type { Command } from '../use-command';

export interface StoryAlertsProps {
  view: StoryView | undefined;
  command: Command;
  failed: boolean;
  onRetry: () => void;
}

/** Refusals, failures, an outage and a failed refresh. */
export function StoryAlerts({
  view,
  command,
  failed,
  onRetry,
}: StoryAlertsProps) {
  if (!view) {
    return (
      failed && (
        <>
          <p>The story is unavailable right now.</p>
          <Button onClick={onRetry}>Try again</Button>
        </>
      )
    );
  }
  const notice = command.notice && NOTICES[command.notice];
  return (
    <>
      {failed && (
        <Alert>
          <AlertDescription>
            The story could not be refreshed. What you see may be out of date.{' '}
            <Button variant="link" onClick={onRetry}>
              Refresh
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {view.phase === 'failed' && <p>{phaseText('failed')}</p>}
      {notice && (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {command.unreadable && (
        <Alert>
          <AlertDescription>
            This tab cannot read its record of an earlier request, so nothing
            can be sent from it. Allow site storage, or close this tab and open
            the story in a new one.
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
