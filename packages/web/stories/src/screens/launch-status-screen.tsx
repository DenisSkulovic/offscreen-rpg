'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { Button } from '@offscreen/design-system';
import { OfferedActions } from '../components/offered-actions';
import { StoriesPage } from '../components/stories-page';
import { offersCheck, toAnnouncement } from '../launch-status';
import { startStateOptions } from '../queries';
import { clearStartRecord } from '../start-record';

export function LaunchStatusScreen({
  clientKey,
  ownerTag,
  renderFrame,
}: Readonly<{
  clientKey: string;
  ownerTag: string;
  /**
   * Lets the host put something around this screen. `storyId` is undefined until the
   * status names the story. Pass it from a client component only.
   */
  renderFrame?: (storyId: string | undefined, screen: ReactNode) => ReactNode;
}>) {
  const read = useQuery(startStateOptions(ownerTag, clientKey));
  const state = read.data;

  // Only a read that finds the start resolves this tab's record of it (STW-19, STW-25).
  const found = state !== undefined && state.state !== 'not_found';
  useEffect(() => {
    if (found) {
      clearStartRecord(ownerTag, clientKey);
    }
  }, [found, ownerTag, clientKey]);

  const screen = (
    <StoriesPage title="Starting your story">
      {/* One polite region whose text changes; an acknowledged start is not announced as started. */}
      <p role="status" className="text-lg">
        {toAnnouncement(state, read.isFetching)}
      </p>
      {state ? (
        <OfferedActions
          state={state}
          ownerTag={ownerTag}
          clientKey={clientKey}
        />
      ) : null}
      {read.isError ? (
        <div role="alert" className="space-y-2">
          <p>
            {state
              ? 'This status may be out of date.'
              : 'We do not know yet whether this story started. Do not begin it again.'}
          </p>
        </div>
      ) : null}
      {offersCheck(state, read.isError) ? (
        <Button
          type="button"
          disabled={read.isFetching}
          onClick={() => {
            read.refetch().catch(() => undefined);
          }}
        >
          Check status
        </Button>
      ) : null}
    </StoriesPage>
  );
  return renderFrame
    ? renderFrame(
        state && state.state !== 'not_found' ? state.storyId : undefined,
        screen,
      )
    : screen;
}
