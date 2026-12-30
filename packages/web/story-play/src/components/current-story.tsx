'use client';

import { askBeforeLeaving, Button, TextLink } from '@offscreen/design-system';
import type { StoryView } from '@offscreen/story-play/schemas';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { type ComponentProps, type RefObject, useRef } from 'react';
import type { Command } from '../hooks/use-command';
import { useFocusHandover } from '../hooks/use-focus-handover';
import type { NewPassage } from '../hooks/use-new-passage';
import type { StreamConnection } from '../hooks/use-story-events';
import type { StoryPromptState } from '../hooks/use-story-prompt';
import { ArchiveLink } from './archive-link';
import { ChoiceList } from './choice-list';
import { ContinuationPanel } from './continuation-panel';
import { Illustration } from './illustration';
import { Passage } from './passage';
import { StoryNav } from './story-nav';
import { StoryProgress } from './story-progress';

/* Only a story that has not begun needs these, so no other loads them. */
const SetupPanel = dynamic(
  async () => (await import('./setup-panel')).SetupPanel,
);
const StoryPrompt = dynamic(
  async () => (await import('./story-prompt')).StoryPrompt,
);

interface CurrentStoryProps {
  ownerTag: string;
  view: StoryView;
  command: Command;
  headingRef: RefObject<HTMLHeadingElement | null>;
  connection: StreamConnection;
  reading: NewPassage;
  prompt: StoryPromptState;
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
  prompt,
}: CurrentStoryProps) {
  const { storyId, passage } = view;
  const refused = refusedOption(view, command);
  const asking = { storyId, ownerTag, disabled: command.status !== 'idle' };
  return (
    <>
      <StoryLinks
        storyId={storyId}
        ownerTag={ownerTag}
        passage={passage?.number ?? null}
      />
      {passage && (
        <Passage passage={passage} headingRef={headingRef} asking={asking} />
      )}
      <ChoiceList view={view} command={command} refused={refused} />
      <StoryProgress
        command={refused === null ? command : { ...command, notice: null }}
        connection={connection}
        heldText={prompt.heldText}
      />
      <StepArea
        ownerTag={ownerTag}
        view={view}
        command={command}
        prompt={prompt}
      />
      {passage && (
        <Illustration
          key={passage.number}
          storyId={storyId}
          ownerTag={ownerTag}
          passage={passage.number}
          illustration={passage.illustration}
        />
      )}
      {reading.offered && (
        <NewPassageNotice headingRef={headingRef} dismiss={reading.dismiss} />
      )}
    </>
  );
}

/** The way to the other pages of the story. */
function StoryLinks({
  storyId,
  ownerTag,
  passage,
}: Omit<ComponentProps<typeof ArchiveLink>, 'label'>) {
  return (
    <StoryNav>
      <TextLink
        render={
          <Link
            href={`/stories/${storyId}/history`}
            onNavigate={askBeforeLeaving}
          />
        }
      >
        Journal
      </TextLink>
      <ArchiveLink storyId={storyId} ownerTag={ownerTag} passage={passage} />
    </StoryNav>
  );
}

/**
 * The setup, then the opening and each continuation. The place stays while they take each
 * other's in it, so that the focus of a control that goes has somewhere to be (SPW-102).
 */
function StepArea({
  ownerTag,
  view,
  command,
  prompt,
}: Pick<CurrentStoryProps, 'ownerTag' | 'view' | 'command' | 'prompt'>) {
  const areaRef = useRef<HTMLDivElement>(null);
  const { continuation, setup } = view;
  return (
    <div ref={areaRef} tabIndex={-1} className="empty:hidden">
      {setup ? (
        <SetupPanel
          ownerTag={ownerTag}
          view={view}
          setup={setup}
          command={command}
          prompt={prompt}
          areaRef={areaRef}
        />
      ) : (
        continuation && (
          <ContinuationPanel
            step={continuation}
            command={command}
            areaRef={areaRef}
          />
        )
      )}
      {!setup && prompt.draft !== null && (
        <StoryPrompt prompt={prompt} stage="begun" areaRef={areaRef} />
      )}
    </div>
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
