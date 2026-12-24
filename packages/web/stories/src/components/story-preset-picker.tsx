'use client';

import { useQuery } from '@tanstack/react-query';
import type { CatalogueTemplates } from '@offscreen/story-play/schemas';
import { presetsOptions } from '../queries';
import { PickerChoices, type PickerItem } from './picker-choices';
import { PickerWindow } from './picker-window';

interface StoryPresetPickerProps {
  ownerTag: string;
  premise: string;
  onChange: (patch: { premise: string }) => void;
}

/** Story presets: choosing one only fills the Story Prompt field (STW-42). */
export function StoryPresetPicker({
  ownerTag,
  premise,
  onChange,
}: StoryPresetPickerProps) {
  const presets = useQuery(presetsOptions(ownerTag));
  const listed = presets.data?.items ?? [];
  const held = listed.find((preset) => preset.text === premise);
  const isOwnText = premise.trim() !== '' && !held;
  return (
    <PickerWindow trigger="Pick a story preset" title="Story presets">
      <PickerChoices
        label="Story presets"
        read={presets}
        wording={WORDING}
        items={listed.map((preset) => toPickerItem(preset, premise, isOwnText))}
        initialId={held?.key}
        onSelect={(key) => {
          onChange({
            premise:
              listed.find((preset) => preset.key === key)?.text ?? premise,
          });
        }}
      />
    </PickerWindow>
  );
}

const WORDING = {
  loading: 'Loading the story presets',
  failed: 'The story presets could not be loaded. You can write your own.',
  stale: 'The story presets could not be refreshed. These may be out of date.',
  empty: 'There are no story presets yet.',
};

function toPickerItem(
  preset: CatalogueTemplates['items'][number],
  premise: string,
  isOwnText: boolean,
): PickerItem {
  const isSelectable = preset.text !== undefined && preset.text !== premise;
  return {
    id: preset.key,
    name: preset.title,
    detail: (
      <>
        <p dir="auto" className="text-muted-foreground">
          {preset.summary}
        </p>
        <p dir="auto" className="whitespace-pre-wrap">
          {preset.text}
        </p>
      </>
    ),
    note:
      isOwnText && isSelectable
        ? 'Select replaces what you have written.'
        : undefined,
    selectable: isSelectable,
  };
}
