import type { StartInput } from '@offscreen/story-play/renewal/schemas';
import { customizationFor, type Preset } from './customize-panel';
import { PREMISE_LIMIT } from './premise-field';
import type { ChosenReference } from './reference-picker';

interface StarterPin {
  key: string;
  version: number;
  digest: string;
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
}): StartInput['source'] | null {
  const { experience, premise, references, profile, preset } = input;
  if (experience) {
    const { key, version, digest } = experience;
    return { kind: 'prepared', pin: JSON.stringify({ key, version, digest }) };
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
