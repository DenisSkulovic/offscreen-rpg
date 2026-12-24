'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Skeleton } from '@offscreen/design-system';
import { CurrentStory } from '../components/current-story';
import { StoryAlerts } from '../components/story-alerts';
import { StoryHeader } from '../components/story-header';
import { StoryRefused } from '../components/story-refused';
import { useStoryEvents } from '../hooks/use-story-events';
import { forgetOtherSessions } from '../command-record';
import { storyViewOptions } from '../queries';
import { isStoryRefused } from '../story-refusal';
import { announcement } from '../story-text';
import { useCommand } from '../hooks/use-command';
import type { StoryView } from '@offscreen/story-play/schemas';
import { useNewPassage } from '../hooks/use-new-passage';

export interface NowScreenProps {
  storyId: string;
  ownerTag: string;
  /** The server-rendered read of the same story. */
  initial?: StoryView | undefined;
}

export function NowScreen({ storyId, ownerTag, initial }: NowScreenProps) {
  const client = useQueryClient();
  // A page restored by the router carries the snapshot it was first rendered with.
  const snapshot = isStoryRefused(client, ownerTag, storyId)
    ? undefined
    : initial;
  const story = useQuery(storyViewOptions(ownerTag, storyId, snapshot));
  const connection = useStoryEvents({ storyId, ownerTag });
  const view = story.data?.kind === 'story' ? story.data.view : undefined;
  const command = useCommand({ storyId, ownerTag, view });
  const headingRef = useRef<HTMLHeadingElement>(null);
  const passage = useNewPassage(view, headingRef);
  // A "Try again" during a read joins it instead of restarting it.
  const retry = () => {
    story.refetch({ cancelRefetch: false }).catch(() => undefined);
  };

  useEffect(() => {
    forgetOtherSessions(ownerTag);
  }, [ownerTag]);

  const refused = story.data?.kind === 'refused';
  const polite = announcement(
    { pending: story.isPending, refused, view },
    command,
    passage.settled,
  );

  return (
    <main className="mx-auto max-w-prose space-y-6 p-4">
      <p role="status" className="sr-only">
        {polite}
      </p>
      {view && (
        <StoryHeader storyId={storyId} ownerTag={ownerTag} view={view} />
      )}
      {/* One persistent region: alerts are announced when its content changes. */}
      <div role="alert" className="space-y-2 empty:hidden">
        {!refused && (
          <StoryAlerts
            view={view}
            command={command}
            failed={story.isError}
            onRetry={retry}
          />
        )}
      </div>
      {refused && <StoryRefused />}
      {view && (
        <CurrentStory
          ownerTag={ownerTag}
          view={view}
          command={command}
          headingRef={headingRef}
          connection={connection}
          reading={passage}
        />
      )}
      {story.isPending && <Skeleton aria-hidden className="h-40 w-full" />}
    </main>
  );
}
