'use client';

import { Button, TextLink } from '@offscreen/design-system';
import type { StoryView } from '@offscreen/story-play/schemas';
import Link from 'next/link';
import type { RefObject } from 'react';
import type { Command } from '../hooks/use-command';
import { useFocusHandover } from '../hooks/use-focus-handover';
import type { NewPassage } from '../hooks/use-new-passage';
import type { StreamConnection } from '../hooks/use-story-events';
import { ArchiveLink } from './archive-link';
import { ChoiceList } from './choice-list';
import { ContinuationPanel } from './continuation-panel';
import { Illustration } from './illustration';
import { Passage } from './passage';
import { StoryNav } from './story-nav';
import { StoryProgress } from './story-progress';

interface CurrentStoryProps {
  ownerTag: string;
  view: StoryView;
  command: Command;
  headingRef: RefObject<HTMLHeadingElement | null>;
  connection: StreamConnection;
  reading: NewPassage;
}

/**
 * The story as it stands. Whatever arrives stands below the options, so it moves neither them nor
 * the text; only the words at the pressed option, a receipt or a refusal, may move those below it
 * (SPW-54).
 */
export function CurrentStory({
  ownerTag,
  view,
  command,
  headingRef,
  connection,
  reading,
}: CurrentStoryProps) {
  const { storyId, passage, continuation } = view;
  const refused = refusedOption(view, command);
  return (
    <>
      <StoryNav>
        <TextLink render={<Link href={`/stories/${storyId}/history`} />}>
          Journal
        </TextLink>
        <ArchiveLink
          storyId={storyId}
          ownerTag={ownerTag}
          passage={passage?.number ?? null}
        />
      </StoryNav>
      {passage && <Passage passage={passage} headingRef={headingRef} />}
      <ChoiceList view={view} command={command} refused={refused} />
      <StoryProgress
        command={refused === null ? command : { ...command, notice: null }}
        connection={connection}
      />
      {continuation && (
        <ContinuationPanel step={continuation} command={command} />
      )}
      {passage && (
        <Illustration
          key={passage.number}
          storyId={storyId}
          ownerTag={ownerTag}
          passage={passage.number}
          illustration={passage.illustration}
          disabled={command.status !== 'idle'}
        />
      )}
      {reading.offered && (
        <NewPassageNotice headingRef={headingRef} dismiss={reading.dismiss} />
      )}
    </>
  );
}

/** Leads to a newer passage. */
function NewPassageNotice({
  headingRef,
  dismiss,
}: {
  headingRef: RefObject<HTMLHeadingElement | null>;
  dismiss: () => void;
}) {
  const buttonRef = useFocusHandover<HTMLButtonElement>(headingRef);
  return (
    <div className="sticky bottom-4">
      <Button
        ref={buttonRef}
        onClick={() => {
          dismiss();
          headingRef.current?.focus();
        }}
      >
        Read new passage
      </Button>
    </div>
  );
}

/** The option of the current passage whose press was refused; an unknown outcome is no refusal. */
function refusedOption(
  { passage }: StoryView,
  { notice, pressed }: Command,
): number | null {
  return notice !== null &&
    notice !== 'stillUnknown' &&
    pressed?.kind === 'choose' &&
    pressed.passage === passage?.number
    ? pressed.option
    : null;
}
