'use client';

import {
  Alert,
  AlertTitle,
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  ReadFailure,
  Textarea,
} from '@offscreen/design-system';
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { type RefObject, useId, useRef, useState } from 'react';
import type { StoryPromptState } from '../hooks/use-story-prompt';
import { BEING_WRITTEN_TEXT } from '../story-text';
import { ChangeButton } from './change-button';

interface StoryPromptProps {
  prompt: StoryPromptState;
  /** `begun`: the prompt is fixed, and only a text that was not saved is left to take along. */
  stage: 'writable' | 'beingWritten' | 'begun';
  /** Takes the focus from the save when it goes. */
  areaRef: RefObject<HTMLElement | null>;
}

/**
 * The Story Prompt of a story that has not begun, for whoever may play it: in full, changeable,
 * and sent only when saved (SPW-89).
 */
export function StoryPrompt({ prompt, stage, areaRef }: StoryPromptProps) {
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [isChecked, setIsChecked] = useState(false);
  const saved = prompt.prompts?.current;
  const text = prompt.draft ?? saved?.prompt;
  if (text === undefined) {
    return <PromptReadFailure prompt={prompt} />;
  }
  return (
    <div className="space-y-2">
      <PromptField
        ref={fieldRef}
        text={text}
        problem={promptProblemText(text, isChecked)}
        readOnly={stage === 'begun'}
        onEdit={prompt.edit}
      />
      <PromptReadFailure prompt={prompt} />
      {prompt.isChangedElsewhere && saved && (
        <ChangedElsewhere saved={saved.prompt} />
      )}
      {stage === 'begun' && (
        <Alert role="alert">
          <AlertTitle>
            The story has begun, so your change cannot be saved.
          </AlertTitle>
        </Alert>
      )}
      {prompt.draft !== null && (
        <DraftActions
          prompt={prompt}
          stage={stage}
          areaRef={areaRef}
          onSave={() => {
            if (promptProblemText(text, true) === null) {
              prompt.save();
            } else {
              setIsChecked(true);
              fieldRef.current?.focus();
            }
          }}
          onDiscard={() => {
            setIsChecked(false);
            fieldRef.current?.focus();
            prompt.discard();
          }}
        />
      )}
    </div>
  );
}

/** A read that failed is told, also where an earlier one is still shown (SPW-63). */
function PromptReadFailure({ prompt }: { prompt: StoryPromptState }) {
  return (
    prompt.isReadFailed && (
      <ReadFailure
        title={`The Story Prompt could not be ${prompt.prompts ? 'refreshed' : 'loaded'}.`}
        onRetry={prompt.reread}
        retrying={prompt.isReading}
      />
    )
  );
}

/** The whole prompt, its size against its bound, and why it cannot be saved. */
function PromptField({
  ref,
  text,
  problem,
  readOnly,
  onEdit,
}: {
  ref: RefObject<HTMLTextAreaElement | null>;
  text: string;
  problem: string | null;
  readOnly: boolean;
  onEdit: (text: string) => void;
}) {
  return (
    <Field invalid={problem !== null}>
      <FieldLabel>Story Prompt</FieldLabel>
      <Textarea
        ref={ref}
        dir="auto"
        value={text}
        readOnly={readOnly}
        onChange={(event) => {
          onEdit(event.target.value);
        }}
      />
      <FieldDescription>
        {text.length} / {STORY_LIMITS.directionUnits}
      </FieldDescription>
      {problem && <FieldError>{problem}</FieldError>}
    </Field>
  );
}

/** The saved text beside the one in the field, which nothing overwrites (SPW-99). */
function ChangedElsewhere({ saved }: { saved: string }) {
  const captionId = useId();
  return (
    <>
      <Alert role="alert">
        <AlertTitle>
          The Story Prompt was changed elsewhere, so your text is not saved.
        </AlertTitle>
      </Alert>
      <figure aria-labelledby={captionId} className="space-y-1">
        <figcaption id={captionId} className="text-sm font-medium">
          Saved now
        </figcaption>
        <p dir="auto" className="wrap-anywhere whitespace-pre-wrap">
          {saved}
        </p>
      </figure>
    </>
  );
}

/** The save that is under way is its own reason. */
function whySaveWaits(
  { pending, blockedText }: StoryPromptState,
  stage: StoryPromptProps['stage'],
): string | null {
  if (stage === 'beingWritten') {
    return BEING_WRITTEN_TEXT;
  }
  return pending?.kind === 'save' ? null : blockedText;
}

function DraftActions({
  prompt,
  stage,
  areaRef,
  onSave,
  onDiscard,
}: Pick<StoryPromptProps, 'prompt' | 'stage' | 'areaRef'> & {
  onSave: () => void;
  onDiscard: () => void;
}) {
  const noteId = useId();
  const reasonId = useId();
  const { pending } = prompt;
  const reason = whySaveWaits(prompt, stage);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        {stage !== 'begun' && (
          <ChangeButton
            areaRef={areaRef}
            heldBy={reason ? reasonId : undefined}
            pending={pending?.kind === 'save'}
            aria-describedby={noteId}
            onClick={onSave}
          >
            {prompt.isChangedElsewhere ? 'Save my text instead' : 'Save change'}
          </ChangeButton>
        )}
        {/* What is under way will be saved, so it cannot be discarded meanwhile. */}
        <Button
          size="choice"
          variant="outline"
          disabled={pending?.kind === 'save'}
          onClick={onDiscard}
        >
          Discard my change
        </Button>
      </div>
      {reason && <p id={reasonId}>{reason}</p>}
      {stage !== 'begun' && (
        <p id={noteId} className="text-sm text-muted-foreground">
          Saving starts nothing.
        </p>
      )}
    </div>
  );
}

/** Why no story can begin from this text, in the words of a start; a blank one once it is sent. */
function promptProblemText(text: string, isSent: boolean): string | null {
  if (text.length > STORY_LIMITS.directionUnits) {
    return 'This is too long to begin.';
  }
  return isSent && text.trim() === ''
    ? 'Write what your story is about, then begin.'
    : null;
}
