'use client';

import { useQuery } from '@tanstack/react-query';
import { PROFILE_LIMITS } from '@offscreen/storyteller/schemas';
import {
  Alert,
  AlertTitle,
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
  hasUnusedEdit,
  isEdited,
  judgeDraft,
  listShownProfiles,
  readDraft,
  type StorytellerChoice,
  type StorytellerProfile,
} from '../storyteller-choice';
import { profilesOptions } from '../queries';
import { PickerChoices, type PickerItem } from './picker-choices';
import { PickerWindow } from './picker-window';

interface StorytellerPickerProps {
  ownerTag: string;
  /** Why the Storyteller now chosen cannot write. */
  problem: string | null;
  /** The chosen profile itself, so the choice outlives a list that drops it. */
  value: StorytellerChoice | undefined;
  onChange: (patch: { chosen: StorytellerChoice }) => void;
}

/** Who will write, and the window that chooses another or edits its prompt (STW-43, STW-46). */
export function StorytellerPicker({
  problem,
  ...props
}: StorytellerPickerProps) {
  const { data } = useQuery(profilesOptions(props.ownerTag));
  // Held here, outside the window, so that closing it loses no edit (STW-65).
  const [drafts, setDrafts] = useState<Drafts>({});
  return (
    <div className="space-y-2">
      <div>
        <p dir="auto">{describeWriter(data, props.value)}</p>
        <p role="status">
          {hasUnusedEdit(drafts, props.value, data?.default?.profileId) &&
            'Your latest change to the storyteller prompt is not used yet. To use it, press Select under Choose a storyteller.'}
        </p>
      </div>
      {problem !== null && (
        <Alert role="alert" variant="destructive">
          <AlertTitle>{problem}</AlertTitle>
        </Alert>
      )}
      <PickerWindow trigger="Choose a storyteller" title="Storytellers">
        <StorytellerChoices
          {...props}
          drafts={drafts}
          onDraft={(id, draft) => {
            setDrafts((held) => ({ ...held, [id]: draft }));
          }}
        />
      </PickerWindow>
    </div>
  );
}

const WORDING = {
  loading: 'Loading the storytellers',
  failed: 'The storytellers could not be loaded.',
  stale: 'The storytellers could not be refreshed. These may be out of date.',
  empty: 'There are no storytellers to choose.',
};

function StorytellerChoices({
  ownerTag,
  value,
  onChange,
  drafts,
  onDraft,
}: Omit<StorytellerPickerProps, 'problem'> & {
  drafts: Drafts;
  onDraft: (profileId: string, draft: StorytellerChoice) => void;
}) {
  const profiles = useQuery(profilesOptions(ownerTag));
  const shown = listShownProfiles(profiles.data?.items ?? [], drafts, value);
  return (
    <PickerChoices
      label="Storytellers"
      read={profiles}
      wording={WORDING}
      items={shown.map((profile) =>
        toPickerItem(
          profile,
          readDraft(drafts, value, profile),
          value,
          (draft) => {
            onDraft(profile.profileId, draft);
          },
        ),
      )}
      initialId={value?.profile.profileId ?? profiles.data?.default?.profileId}
      onSelect={(id) => {
        const profile = shown.find((p) => p.profileId === id);
        if (profile) {
          onChange({ chosen: readDraft(drafts, value, profile) });
        }
      }}
    />
  );
}

/** One Storyteller of the window: what is read about it, and whether Select takes it. */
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
        <p dir="auto" className="whitespace-pre-wrap">
          {profile.description}
        </p>
        <StorytellerPrompt
          draft={draft}
          onChange={(prompt) => {
            onEdit({ profile: draft.profile, prompt });
          }}
        />
      </>
    ),
    note: replaces && `Select replaces your edited prompt for ${replaces}.`,
    selectable,
  };
}

/** The viewed Storyteller's instructions, editable for this story (STW-46). */
function StorytellerPrompt({
  draft,
  onChange,
}: {
  draft: StorytellerChoice;
  onChange: (prompt: string) => void;
}) {
  const size = new TextEncoder().encode(draft.prompt).length;
  const problem = describeProblem(draft.prompt, size);
  return (
    <Field className="p-1" invalid={problem !== undefined}>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <FieldLabel>Storyteller prompt</FieldLabel>
        {isEdited(draft) && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onChange(draft.profile.instructions);
            }}
          >
            Restore original
          </Button>
        )}
      </div>
      <Textarea
        dir="auto"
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
