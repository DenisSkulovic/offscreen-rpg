import type { CatalogueTemplates } from '@offscreen/story-play/schemas';
import { PickerDialog } from './picker-dialog';

/** Story presets: choosing one only fills the Story Prompt field (STW-42). */
export function StoryPresetPicker({
  presets,
  failed,
  premise,
  onFill,
}: Readonly<{
  presets: CatalogueTemplates['items'] | undefined;
  failed: boolean;
  premise: string;
  onFill: (text: string) => void;
}>) {
  const held = presets?.find((preset) => preset.text === premise);
  const ownWords = premise.trim() !== '' && !held;
  const reading = failed
    ? 'Story presets could not be read. You can write your own.'
    : 'Loading story presets';
  return (
    <PickerDialog
      trigger="Pick a story preset"
      title="Story presets"
      items={(presets ?? []).map((preset) => {
        const selectable = preset.text !== undefined && preset.text !== premise;
        return {
          id: preset.key,
          name: preset.title,
          detail: (
            <>
              <p className="text-muted-foreground">{preset.summary}</p>
              <p className="whitespace-pre-wrap">{preset.text}</p>
            </>
          ),
          note:
            ownWords && selectable
              ? 'Select replaces what you have written.'
              : undefined,
          selectable,
        };
      })}
      initialId={held?.key}
      unavailable={presets ? 'There are no story presets yet.' : reading}
      failed={failed}
      onSelect={(key) => {
        onFill(presets?.find((preset) => preset.key === key)?.text ?? premise);
      }}
    />
  );
}
