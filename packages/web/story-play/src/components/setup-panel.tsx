'use client';

import { Alert, AlertTitle, Button } from '@offscreen/design-system';
import type { StoryView } from '@offscreen/story-play/schemas';
import { type RefObject, useId } from 'react';
import type { Command } from '../hooks/use-command';
import type { StoryPromptState } from '../hooks/use-story-prompt';
import {
  changeNoticeText,
  DECISION_TEXT,
  isDecisionShown,
} from '../story-text';
import { ArchiveLink } from './archive-link';
import { ChangeButton } from './change-button';
import { CommandButton } from './command-button';
import { StepStatus } from './continuation-panel';
import { StoryPrompt } from './story-prompt';

interface SetupPanelProps {
  ownerTag: string;
  view: StoryView;
  setup: NonNullable<StoryView['setup']>;
  command: Command;
  prompt: StoryPromptState;
  areaRef: RefObject<HTMLElement | null>;
}

/** With the id of the words that say what a command waits for. */
type HeldProps = SetupPanelProps & { heldBy: string | undefined };

/**
 * A story that has not begun: how its setup stands, its documents, its Story Prompt and the
 * commands that the story view offers, and no other (SPW-97). While the prompt's text is changed
 * and not saved, every other command waits (SPW-98).
 */
export function SetupPanel(props: SetupPanelProps) {
  const { ownerTag, view, setup, command, prompt, areaRef } = props;
  const { continuation } = view;
  const { current } = setup;
  const reasonId = useId();
  const heldBy = prompt.heldText === null ? undefined : reasonId;
  return (
    <section aria-label="Setup" className="space-y-3">
      {continuation ? (
        <StepStatus
          step={continuation}
          command={command}
          areaRef={areaRef}
          written="setup"
          heldBy={heldBy}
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
      <StoryPrompt
        prompt={prompt}
        stage={continuation?.state === 'writing' ? 'beingWritten' : 'writable'}
        areaRef={areaRef}
      />
      {heldBy && Object.keys(setup.commands).length > 0 && (
        <p id={reasonId}>{prompt.heldText}</p>
      )}
      <FirstPassage {...props} heldBy={heldBy} />
      <KeepSetup {...props} heldBy={heldBy} />
      <NewSetup {...props} heldBy={heldBy} />
      <UndoChange {...props} heldBy={heldBy} />
      <ChangeNotice prompt={prompt} isDecisionOpen={setup.decisionOpen} />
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
function FirstPassage({ setup, command, areaRef, heldBy }: HeldProps) {
  const reasonId = useId();
  const { beginStory } = setup.commands;
  if (beginStory) {
    return (
      <CommandButton
        command={command}
        body={{ kind: 'begin', ...beginStory }}
        areaRef={areaRef}
        heldBy={heldBy}
      >
        Write the first passage
      </CommandButton>
    );
  }
  if (!isDecisionShown(setup)) {
    return null;
  }
  return (
    <div className="space-y-1">
      <Button
        size="choice"
        disabled
        focusableWhenDisabled
        aria-describedby={heldBy ? `${reasonId} ${heldBy}` : reasonId}
      >
        Write the first passage
      </Button>
      <p id={reasonId}>{DECISION_TEXT}</p>
    </div>
  );
}

function KeepSetup({ setup, prompt, areaRef, heldBy }: HeldProps) {
  const { keepSetup } = setup.commands;
  return (
    keepSetup && (
      <ChangeButton
        variant="outline"
        areaRef={areaRef}
        heldBy={heldBy}
        pending={prompt.pending?.kind === 'keep'}
        onClick={() => {
          prompt.keep(keepSetup);
        }}
      >
        Keep this setup
      </ChangeButton>
    )
  );
}

/** Offered while a decision is open: saving the earlier text again closes it (SPW-92). */
function UndoChange({ setup, prompt, areaRef, heldBy }: HeldProps) {
  const earlier = prompt.prompts?.earlier;
  const { pending } = prompt;
  return (
    setup.commands.keepSetup &&
    earlier && (
      <ChangeButton
        variant="outline"
        areaRef={areaRef}
        heldBy={heldBy}
        pending={pending?.kind === 'save' && pending.prompt === earlier.prompt}
        onClick={() => {
          prompt.undo(earlier);
        }}
      >
        Undo my change
      </ChangeButton>
    )
  );
}

/** Why a change was not made; a text changed elsewhere is told by the field instead. */
function ChangeNotice({
  prompt,
  isDecisionOpen,
}: {
  prompt: StoryPromptState;
  isDecisionOpen: boolean;
}) {
  const { outcome, isChangedElsewhere } = prompt;
  const isSaveUnchanged =
    outcome?.kind === 'save' &&
    outcome.code === null &&
    outcome.wasOpen === isDecisionOpen;
  return (
    <>
      {outcome?.code && !isChangedElsewhere && (
        <Alert role="alert">
          <AlertTitle>
            {changeNoticeText(outcome.kind, outcome.code)}
          </AlertTitle>
        </Alert>
      )}
      {/* A decision that opens or closes is told by the screen (SPW-102). */}
      <p role="status" className="empty:absolute">
        {isSaveUnchanged && 'Your change is saved.'}
      </p>
    </>
  );
}

function NewSetup({ setup, command, areaRef, heldBy }: HeldProps) {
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
          heldBy={heldBy}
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
