'use client';

import { useRef, useState, type SubmitEvent } from 'react';
import {
  ActionButton,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldLabel,
  Input,
} from '@offscreen/design-system';
import { storyTitleSchema, STORY_LIMITS } from '@offscreen/stories/schemas';
import { type NameChange, useRenameStory } from '../hooks/use-rename-story';
import { isNameConflict, renameFailureText } from '../refusals';

interface RenameStoryProps {
  ownerTag: string;
  storyId: string;
  /** The name the story has, as last read. */
  name: string;
  isOpen: boolean;
  onClose: () => void;
}

/**
 * The window that changes a story's name (STW-110). It stays mounted while it is closed, so that a
 * name on its way is still waited for when it is opened again.
 */
export function RenameStory({
  ownerTag,
  storyId,
  name,
  isOpen,
  onClose,
}: RenameStoryProps) {
  const command = useRenameStory({ ownerTag, storyId });
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          // A change on its way keeps its wait; forgetting it would leave Save dead.
          if (command.status !== 'pending') {
            command.reset();
          }
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename the story</DialogTitle>
        </DialogHeader>
        <NameForm
          name={name}
          status={command.status}
          error={command.error}
          onSave={(change) => {
            command.save(change, onClose);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

interface NameFormProps {
  name: string;
  status: 'idle' | 'pending' | 'failed';
  error: Error | null;
  onSave: (change: NameChange) => void;
}

/** Mounted at each opening, so it starts with the name as it is. */
function NameForm({ name, status, error, onSave }: NameFormProps) {
  const [value, setValue] = useState(name);
  // The name the person has been shown, which theirs replaces; a later read does not change it.
  const [shown, setShown] = useState(name);
  const [isChecked, setIsChecked] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const parsed = storyTitleSchema.safeParse(value);
  const isWrong = isChecked && !parsed.success;

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    setIsChecked(true);
    if (!parsed.success) {
      inputRef.current?.focus();
      return;
    }
    // After a change elsewhere the window says the name now, so that one is replaced.
    const replaces = isNameConflict(error) ? name : shown;
    setShown(replaces);
    onSave({ name: parsed.data, replaces });
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-4">
      <Field invalid={isWrong}>
        <FieldLabel>Name</FieldLabel>
        <Input
          ref={inputRef}
          name="name"
          autoComplete="off"
          dir="auto"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
          }}
        />
        {isWrong && (
          <FieldError>
            Enter a name of at most {STORY_LIMITS.titleCodePoints} characters.
          </FieldError>
        )}
      </Field>
      <ActionButton
        type="submit"
        status={status}
        pendingLabel="Saving the name."
        failure={error && renameFailureText(error, name)}
      >
        Save name
      </ActionButton>
    </form>
  );
}
