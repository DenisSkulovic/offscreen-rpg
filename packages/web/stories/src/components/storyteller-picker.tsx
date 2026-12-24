import type { CatalogueProfiles } from '@offscreen/story-play/schemas';
import { PROFILE_LIMITS } from '@offscreen/storyteller/schemas';
import {
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Textarea,
} from '@offscreen/design-system';
import { useState } from 'react';
import {
  describeProblem,
  describeWriter,
  type Drafts,
  isEdited,
  judgeDraft,
  listShownProfiles,
  readDraft,
  type StorytellerChoice,
  type StorytellerProfile,
} from '../storyteller-choice';
import { PickerDialog, type PickerItem } from './picker-dialog';

/** The viewed Storyteller's instructions, editable for this story (STW-46). */
function StorytellerPrompt({
  draft,
  onChange,
}: Readonly<{
  draft: StorytellerChoice;
  onChange: (prompt: string) => void;
}>) {
  const size = new TextEncoder().encode(draft.prompt).length;
  const problem = describeProblem(draft.prompt, size);
  return (
    <Field className="p-1" invalid={problem !== undefined}>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <FieldLabel>Storyteller prompt</FieldLabel>
        {isEdited(draft) ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onChange(draft.profile.instructions);
            }}
          >
            Restore original
          </Button>
        ) : null}
      </div>
      <Textarea
        className="max-h-64 min-h-32"
        value={draft.prompt}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldDescription>
        {size} / {PROFILE_LIMITS.bodyBytes}
      </FieldDescription>
      {problem !== undefined && <FieldError>{problem}</FieldError>}
    </Field>
  );
}

/** One Storyteller of the dialog: what is read about it, and whether Select takes it. */
function toPickerItem(
  profile: StorytellerProfile,
  draft: StorytellerChoice,
  value: StorytellerChoice | undefined,
  onEdit: (draft: StorytellerChoice) => void,
): PickerItem {
  const { selectable, replaces } = judgeDraft(profile, draft, value);
  return {
    id: profile.profileId,
    name: profile.name,
    detail: (
      <>
        <p className="whitespace-pre-wrap">{profile.description}</p>
        <StorytellerPrompt
          draft={draft}
          onChange={(prompt) => {
            onEdit({ profile: draft.profile, prompt });
          }}
        />
      </>
    ),
    note: replaces
      ? `Select replaces your edited prompt for ${replaces}.`
      : undefined,
    selectable,
  };
}

export function StorytellerPicker({
  profiles,
  failed,
  value,
  onChange,
}: Readonly<{
  profiles: CatalogueProfiles | undefined;
  failed: boolean;
  /** The chosen profile itself, so the choice outlives a list that drops it. */
  value: StorytellerChoice | undefined;
  onChange: (choice: StorytellerChoice) => void;
}>) {
  /** Edits of the open dialog, by profile. */
  const [drafts, setDrafts] = useState<Drafts>({});
  const shown = listShownProfiles(profiles?.items ?? [], drafts, value);
  return (
    <div className="space-y-2">
      <p>{describeWriter(profiles, failed, value)}</p>
      <PickerDialog
        trigger="Choose a storyteller"
        title="Storytellers"
        items={shown.map((profile) =>
          toPickerItem(
            profile,
            readDraft(drafts, value, profile),
            value,
            (draft) => {
              setDrafts({ ...drafts, [profile.profileId]: draft });
            },
          ),
        )}
        initialId={value?.profile.profileId ?? profiles?.default?.profileId}
        unavailable={
          profiles
            ? 'There are no storytellers to choose.'
            : describeWriter(profiles, failed, undefined)
        }
        failed={failed}
        onOpen={() => {
          setDrafts({});
        }}
        onSelect={(id) => {
          const profile = shown.find((p) => p.profileId === id);
          if (profile) {
            onChange(readDraft(drafts, value, profile));
          }
        }}
      />
    </div>
  );
}
