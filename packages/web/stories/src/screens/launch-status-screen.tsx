'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { StartState } from '@offscreen/story-play/schemas';
import type { ReactNode } from 'react';
import { Button, ReadFailure } from '@offscreen/design-system';
import { OfferedActions } from '../components/offered-actions';
import { StartProblems } from '../components/start-problems';
import { StoriesPage } from '../components/stories-page';
import { useRecordRemoval } from '../hooks/use-record-removal';
import { useRefusalLeftBehind } from '../hooks/use-start';
import { offersCheck, toAnnouncement } from '../launch-status';
import { startStateOptions } from '../queries';

interface LaunchStatusScreenProps {
  clientKey: string;
  ownerTag: string;
  /**
   * Lets the host put something around this screen. `storyId` is undefined until the
   * status names the story. Pass it from a client component only.
   */
  renderFrame?: (storyId: string | undefined, screen: ReactNode) => ReactNode;
}

export function LaunchStatusScreen({
  clientKey,
  ownerTag,
  renderFrame,
}: LaunchStatusScreenProps) {
  const read = useQuery(startStateOptions(ownerTag, clientKey));
  const state = read.data;
  const storyId =
    state && state.state !== 'not_found' ? state.storyId : undefined;
  useRecordRemoval(ownerTag, clientKey, storyId !== undefined);

  const refusal = useRefusalLeftBehind(ownerTag)?.outcome;

  const screen = (
    <StoriesPage title="Starting your story">
      {refusal?.clientKey === clientKey ? (
        <StartProblems outcome={refusal} unreadable={false} />
      ) : (
        <StartProgress read={read} ownerTag={ownerTag} clientKey={clientKey} />
      )}
    </StoriesPage>
  );
  return renderFrame ? renderFrame(storyId, screen) : screen;
}

function StartProgress({
  read,
  ownerTag,
  clientKey,
}: {
  read: UseQueryResult<StartState>;
  ownerTag: string;
  clientKey: string;
}) {
  const state = read.data;
  return (
    <>
      {/* One polite region whose text changes; an acknowledged start is not announced as started. */}
      <p role="status" className="text-lg">
        {toAnnouncement(state, read.isFetching)}
      </p>
      {state && (
        <OfferedActions
          state={state}
          ownerTag={ownerTag}
          clientKey={clientKey}
        />
      )}
      {read.isError && (
        <ReadFailure
          title="The status of this start could not be read."
          description={
            state
              ? 'What you see may be out of date.'
              : 'We do not know yet whether this story started. Do not begin it again.'
          }
        />
      )}
      {/* One button for every check, so it keeps the focus whatever the read answers. */}
      {offersCheck(state, read.isError) && (
        <Button
          size="touch"
          pending={read.isFetching}
          onClick={() => {
            // The failure shows through the read.
            read.refetch().catch(() => undefined);
          }}
        >
          Check status
        </Button>
      )}
    </>
  );
}
