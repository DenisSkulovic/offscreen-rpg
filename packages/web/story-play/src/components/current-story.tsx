'use client';

import type { RefObject } from 'react';
import { Button } from '@offscreen/design-system';
import { ChoiceList } from './choice-list';
import { ContinuationPanel } from './continuation-panel';
import { Illustration } from './illustration';
import { Passage } from './passage';
import { StoryProgress } from './story-progress';
import type { StreamConnection } from '../hooks/use-story-events';
import type { Command } from '../hooks/use-command';
import type { useNewPassage } from '../hooks/use-new-passage';
import type { StoryView } from '@offscreen/story-play/schemas';

interface CurrentStoryProps {
  ownerTag: string;
  view: StoryView;
  command: Command;
  headingRef: RefObject<HTMLHeadingElement | null>;
  connection: StreamConnection;
  reading: ReturnType<typeof useNewPassage>;
}

export function CurrentStory({
  ownerTag,
  view,
  command,
  headingRef,
  connection,
  reading,
}: CurrentStoryProps) {
  const { passage, continuation } = view;
  return (
    <>
      {passage && (
        <Passage
          passage={passage}
          headingRef={headingRef}
          illustration={
            <Illustration
              storyId={view.storyId}
              ownerTag={ownerTag}
              passage={passage.number}
              illustration={passage.illustration}
              disabled={command.blocked}
            />
          }
        />
      )}
      <StoryProgress command={command} connection={connection} />
      {continuation && (
        <ContinuationPanel step={continuation} command={command} />
      )}
      <ChoiceList view={view} command={command} />
      {reading.offered && (
        <div className="sticky bottom-4">
          <Button
            onClick={() => {
              reading.dismiss();
              headingRef.current?.focus();
            }}
          >
            Read new passage
          </Button>
        </div>
      )}
    </>
  );
}
