import type { CatalogueProfiles } from '@offscreen/story-play/schemas';
import { PickerDialog } from './picker-dialog';

export type StorytellerProfile = CatalogueProfiles['items'][number];

/** Who will write; without a choice, the server's default (STW-43). */
function writerText(
  profiles: CatalogueProfiles | undefined,
  failed: boolean,
  value: StorytellerProfile | undefined,
): string {
  if (value) {
    return `Storyteller: ${value.name}`;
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

export function StorytellerPicker({
  profiles,
  failed,
  value,
  onChange,
}: Readonly<{
  profiles: CatalogueProfiles | undefined;
  failed: boolean;
  /** The chosen profile itself, so the choice outlives a list that drops it. */
  value: StorytellerProfile | undefined;
  onChange: (profile: StorytellerProfile | undefined) => void;
}>) {
  const items = profiles?.items ?? [];
  return (
    <div className="space-y-2">
      <p>{writerText(profiles, failed, value)}</p>
      <PickerDialog
        trigger="Choose a storyteller"
        title="Storytellers"
        items={items.map((profile) => ({
          id: profile.profileId,
          name: profile.name,
          detail: <p className="whitespace-pre-wrap">{profile.description}</p>,
          selectable: profile.headRevisionId !== value?.headRevisionId,
        }))}
        initialId={value?.profileId ?? profiles?.default?.profileId}
        unavailable={
          profiles
            ? 'There are no storytellers to choose.'
            : writerText(profiles, failed, undefined)
        }
        failed={failed}
        onSelect={(id) => {
          onChange(items.find((profile) => profile.profileId === id));
        }}
      />
    </div>
  );
}
