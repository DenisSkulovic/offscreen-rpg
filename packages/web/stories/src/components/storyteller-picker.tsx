import type { CatalogueProfiles } from '@offscreen/story-play/schemas';
import {
  PROFILE_LIMITS,
  profileBodySchema,
} from '@offscreen/storyteller/schemas';
import { Button, Label, Textarea } from '@offscreen/design-system';
import { useId, useState } from 'react';
import { PickerDialog, type PickerItem } from './picker-dialog';

export type StorytellerProfile = CatalogueProfiles['items'][number];

/** A Storyteller taken for the start: the revision that filled the text, and the text. */
export interface StorytellerChoice {
  profile: StorytellerProfile;
  prompt: string;
}

export const isEdited = ({ profile, prompt }: StorytellerChoice) =>
  prompt !== profile.instructions;

/** Who will write; without a choice, the server's default (STW-43). */
function writerText(
  profiles: CatalogueProfiles | undefined,
  failed: boolean,
  value: StorytellerChoice | undefined,
): string {
  if (value) {
    const edited = isEdited(value) ? ', prompt edited' : '';
    return `Storyteller: ${value.profile.name}${edited}`;
  }
  if (!profiles) {
    return failed
      ? 'Storytellers could not be read. The default storyteller will write your story.'
      : 'Loading storytellers';
  }
  if (!profiles.default) {
    return 'The default storyteller is unavailable; choose one to continue.';
  }
  const { profileId } = profiles.default;
  const fallback = profiles.items.find((p) => p.profileId === profileId);
  return fallback
    ? `Storyteller: ${fallback.name} (default)`
    : 'Storyteller: the default storyteller';
}

/** What is wrong with a text beyond Storyteller's bound, after its size (STW-46). */
function problemOf(text: string, size: number): string {
  if (profileBodySchema.safeParse(text).success) {
    return '';
  }
  if (text.trim() === '') {
    return ' - blank';
  }
  return size > PROFILE_LIMITS.bodyBytes ? ' - too long' : ' - cannot be used';
}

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
  const problem = problemOf(draft.prompt, size);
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

type Drafts = Readonly<Record<string, StorytellerChoice>>;

/** An edited text stays with the revision that filled it (STW-47). */
function draftOf(
  drafts: Drafts,
  value: StorytellerChoice | undefined,
  profile: StorytellerProfile,
): StorytellerChoice {
  const draft = drafts[profile.profileId];
  if (draft) {
    return draft;
  }
  return value?.profile.profileId === profile.profileId && isEdited(value)
    ? value
    : { profile, prompt: profile.instructions };
}

/**
 * The listed Storytellers, and any with an edited text that a later read no longer lists, so that
 * Select never takes another by accident (STW-46).
 */
function shownProfiles(
  listed: readonly StorytellerProfile[],
  drafts: Drafts,
  value: StorytellerChoice | undefined,
): readonly StorytellerProfile[] {
  const shown = new Map(listed.map((profile) => [profile.profileId, profile]));
  for (const held of [value, ...Object.values(drafts)]) {
    if (held && isEdited(held) && !shown.has(held.profile.profileId)) {
      shown.set(held.profile.profileId, held.profile);
    }
  }
  return [...shown.values()];
}

/** One Storyteller of the dialog: what is read about it, and whether Select takes it. */
function itemOf(
  profile: StorytellerProfile,
  draft: StorytellerChoice,
  value: StorytellerChoice | undefined,
  onEdit: (draft: StorytellerChoice) => void,
): PickerItem {
  const chosen =
    value?.profile.headRevisionId === draft.profile.headRevisionId &&
    value.prompt === draft.prompt;
  const replaces =
    value && isEdited(value) && value.profile.profileId !== profile.profileId;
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
      ? `Select replaces your edited prompt for ${value.profile.name}.`
      : undefined,
    selectable: !chosen && profileBodySchema.safeParse(draft.prompt).success,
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
  const shown = shownProfiles(profiles?.items ?? [], drafts, value);
  return (
    <div className="space-y-2">
      <p>{writerText(profiles, failed, value)}</p>
      <PickerDialog
        trigger="Choose a storyteller"
        title="Storytellers"
        items={shown.map((profile) =>
          itemOf(profile, draftOf(drafts, value, profile), value, (draft) => {
            setDrafts({ ...drafts, [profile.profileId]: draft });
          }),
        )}
        initialId={value?.profile.profileId ?? profiles?.default?.profileId}
        unavailable={
          profiles
            ? 'There are no storytellers to choose.'
            : writerText(profiles, failed, undefined)
        }
        failed={failed}
        onOpen={() => {
          setDrafts({});
        }}
        onSelect={(id) => {
          const profile = shown.find((p) => p.profileId === id);
          if (profile) {
            onChange(draftOf(drafts, value, profile));
          }
        }}
      />
    </div>
  );
}
