import { useId } from 'react';
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';
import type { CatalogueProfiles } from '@offscreen/story-play/renewal/schemas';
import {
  expandPreset,
  INVENTION_DOMAINS,
  type InventionPreset,
} from '@offscreen/stories/schemas';

type Preset = Exclude<InventionPreset, 'custom'>;

const PRESETS: { value: Preset; label: string }[] = [
  { value: 'open-world', label: 'Open world' },
  { value: 'grounded-expansion', label: 'Grounded expansion' },
  { value: 'canon-bound', label: 'Canon bound' },
];

const ceiling = {
  characters: 'broad',
  places: 'broad',
  groups: 'broad',
  worldElements: 'broad',
  history: 'broad',
} as const;

export type { Preset };

/** The creative settings a prompt start sends: the preset's levels, without a ceiling (SP-11). */
export function customizationFor(preset: Preset) {
  const { inventionCeiling: _ceiling, ...customization } = settingsFor(preset);
  return customization;
}

/** The settings a custom world sends for a preset. */
export function settingsFor(preset: Preset) {
  const invention = expandPreset(preset, ceiling);
  if (!invention) {
    throw new Error(`No invention levels for the preset ${preset}`);
  }
  return {
    overrides: {},
    invention,
    inventionPreset: preset,
    inventionCeiling: ceiling,
  };
}

export function CustomizePanel({
  preset,
  onPreset,
  defaults,
}: Readonly<{
  preset: Preset;
  onPreset: (preset: Preset) => void;
  defaults: CatalogueProfiles['items'][number]['creativeDefaults'] | undefined;
}>) {
  const id = useId();
  const { invention } = settingsFor(preset);
  return (
    <details className="space-y-3">
      <summary className="cursor-pointer font-medium">Customize</summary>
      <div className="space-y-1">
        <Label htmlFor={id}>How much may the storyteller invent?</Label>
        <Select
          items={PRESETS}
          value={preset}
          onValueChange={(next) => {
            if (next !== null) {
              onPreset(next);
            }
          }}
        >
          <SelectTrigger id={id} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRESETS.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <ul className="text-sm">
        {INVENTION_DOMAINS.map((domain) => (
          <li key={domain}>
            {domain}: {invention[domain]}
          </li>
        ))}
      </ul>
      {Object.entries(defaults ?? {}).map(([name, setting]) => (
        <p key={name} className="text-sm">
          {name} (from the storyteller):{' '}
          {Object.values(setting ?? {})
            .flat()
            .join(', ')}
        </p>
      ))}
    </details>
  );
}
