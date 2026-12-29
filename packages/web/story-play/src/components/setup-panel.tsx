'use client';

import { Button } from '@offscreen/design-system';
import type { StoryView } from '@offscreen/story-play/schemas';
import { type RefObject, useId } from 'react';
import type { Command } from '../hooks/use-command';
import { DECISION_TEXT } from '../story-text';
import { ArchiveLink } from './archive-link';
import { CommandButton } from './command-button';
import { StepStatus } from './continuation-panel';

interface SetupPanelProps {
  ownerTag: string;
  view: StoryView;
  setup: NonNullable<StoryView['setup']>;
  command: Command;
  areaRef: RefObject<HTMLElement | null>;
}

/**
 * A story that has not begun: how its setup stands, its documents, and the commands that the story
 * view offers, and no other (SPW-97).
 */
export function SetupPanel(props: SetupPanelProps) {
  const { ownerTag, view, setup, command, areaRef } = props;
  const { continuation } = view;
  const { current } = setup;
  return (
    <section aria-label="Setup" className="space-y-3">
      {continuation ? (
        <StepStatus
          step={continuation}
          command={command}
          areaRef={areaRef}
          written="setup"
        />
      ) : (
        <p>The setup is ready. Nothing goes on by itself.</p>
      )}
      <RetryGone {...props} />
      {current !== null && (
        <>
          {continuation && <p>The present setup stays.</p>}
          <p>
            <ArchiveLink
              storyId={view.storyId}
              ownerTag={ownerTag}
              passage={0}
              label="Read the setup"
            />
          </p>
        </>
      )}
      <FirstPassage {...props} />
      <NewSetup {...props} />
    </section>
  );
}

/** Whoever may play is told why a failed setup has no retry: its Story Prompt is another by now. */
function RetryGone({ view, setup }: SetupPanelProps) {
  const { continuation } = view;
  return (
    continuation?.state === 'failed' &&
    !continuation.retry &&
    setup.commands.requestSetup && (
      <p>The Story Prompt has changed, so this setup cannot be tried again.</p>
    )
  );
}

/** The main action; while a decision is open it waits, and says for what (SPW-93). */
function FirstPassage({ setup, command, areaRef }: SetupPanelProps) {
  const reasonId = useId();
  const { beginStory, requestSetup } = setup.commands;
  if (beginStory) {
    return (
      <CommandButton
        command={command}
        body={{ kind: 'begin', ...beginStory }}
        areaRef={areaRef}
      >
        Write the first passage
      </CommandButton>
    );
  }
  if (!setup.decisionOpen || !requestSetup) {
    return null;
  }
  return (
    <div className="space-y-1">
      <Button
        size="choice"
        disabled
        focusableWhenDisabled
        aria-describedby={reasonId}
      >
        Write the first passage
      </Button>
      <p id={reasonId}>{DECISION_TEXT}</p>
    </div>
  );
}

function NewSetup({ setup, command, areaRef }: SetupPanelProps) {
  const noteId = useId();
  const { requestSetup } = setup.commands;
  return (
    requestSetup && (
      <div className="space-y-1">
        <CommandButton
          variant="outline"
          command={command}
          body={{ kind: 'setup', ...requestSetup }}
          areaRef={areaRef}
          aria-describedby={noteId}
        >
          Write a new setup
        </CommandButton>
        <p id={noteId} className="text-sm text-muted-foreground">
          {setup.current === null
            ? 'It uses your allowance.'
            : 'It uses your allowance and takes the place of this one.'}
        </p>
      </div>
    )
  );
}
