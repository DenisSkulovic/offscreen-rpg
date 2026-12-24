import type { CatalogueProfiles } from '@offscreen/story-play/schemas';
import { PROFILE_LIMITS } from '@offscreen/storyteller/schemas';
import { Button, Label, Textarea } from '@offscreen/design-system';
import { useId, useState } from 'react';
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
  const id = useId();
  const size = new TextEncoder().encode(draft.prompt).length;
  const problem = describeProblem(draft.prompt, size);
  return (
    <div className="space-y-1 p-1">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <Label htmlFor={id}>Storyteller prompt</Label>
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
        id={id}
        className="max-h-64 min-h-32"
        aria-describedby={`${id}-size`}
        aria-invalid={problem !== ''}
        value={draft.prompt}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <p id={`${id}-size`} className="text-sm">
        {size} / {PROFILE_LIMITS.bodyBytes}
        {problem}
      </p>
    </div>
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
