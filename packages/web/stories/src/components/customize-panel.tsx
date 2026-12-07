import type { CatalogueProfiles } from '@offscreen/story-play/schemas';
import {
  expandPreset,
  INVENTION_DOMAINS,
  type InventionPreset,
} from '@offscreen/stories/schemas';

type Preset = Exclude<InventionPreset, 'custom'>;

const PRESET_LABELS: Record<Preset, string> = {
  'open-world': 'Open world',
  'grounded-expansion': 'Grounded expansion',
  'canon-bound': 'Canon bound',
};

const ceiling = {
  characters: 'broad',
  places: 'broad',
  groups: 'broad',
  worldElements: 'broad',
  history: 'broad',
} as const;

export type { Preset };

/** The settings a custom world sends for a preset. */
export function settingsFor(preset: Preset) {
  return {
    overrides: {},
    invention: expandPreset(preset, ceiling)!,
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
  const { invention } = settingsFor(preset);
  return (
    <details className="space-y-3">
      <summary className="cursor-pointer font-medium">Customize</summary>
      <label className="block space-y-1">
        <span>How much may the storyteller invent?</span>
        <select
          className="w-full rounded-lg border bg-background p-2"
          value={preset}
          onChange={(event) => onPreset(event.target.value as Preset)}
        >
          {Object.entries(PRESET_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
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
