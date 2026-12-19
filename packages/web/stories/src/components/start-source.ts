import type { StartInput } from '@offscreen/story-play/renewal/schemas';
import { INVENTION_DOMAINS, type Invention } from '@offscreen/stories/schemas';
import { customizationFor, type Preset } from './customize-panel';
import { PREMISE_LIMIT } from './premise-field';
import type { ChosenReference } from './reference-picker';

interface StarterPin {
  key: string;
  version: number;
  digest: string;
  recommendedInvention: Invention;
}

/**
 * What the participant chose: a prepared experience wins. A Story Prompt must be nonempty after
 * trimming and no longer than the field limit; it is sent exactly as typed.
 */
export function startSource(input: {
  experience: StarterPin | undefined;
  premise: string;
  references: readonly ChosenReference[];
  profile: { id: string; revision: number } | undefined;
  preset: Preset;
  adjusted?: Partial<Invention>;
}): StartInput['source'] | null {
  const { experience, premise, references, profile, preset, adjusted } = input;
  if (experience) {
    const { key, version, digest } = experience;
    const pin = JSON.stringify({ key, version, digest });
    // Only a changed level is customization; a start that adjusts nothing sends none (SP-13).
    const changed = INVENTION_DOMAINS.some(
      (domain) =>
        adjusted?.[domain] !== undefined &&
        adjusted[domain] !== experience.recommendedInvention[domain],
    );
    return changed
      ? {
          kind: 'prepared',
          pin,
          customization: {
            overrides: {},
            invention: { ...experience.recommendedInvention, ...adjusted },
            inventionPreset: 'custom',
          },
        }
      : { kind: 'prepared', pin };
  }
  if (premise.trim().length === 0 || premise.length > PREMISE_LIMIT) {
    return null;
  }
  return {
    kind: 'prompt',
    prompt: premise,
    ...(profile ? { profile } : {}),
    customization: customizationFor(preset),
    ...(references.length > 0 && {
      references: references.map(({ collectionId }) => collectionId),
    }),
  };
}
