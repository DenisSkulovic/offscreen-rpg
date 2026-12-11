import type {
  ExecutionMode,
  LaunchSelection,
} from '@offscreen/story-play/schemas';
import { settingsFor, type Preset } from './customize-panel';
import { PREMISE_LIMIT } from './premise-field';
import type { ChosenReference } from './reference-picker';

interface StarterPin {
  key: string;
  version: number;
  digest: string;
}
interface StorytellerPin {
  profileId: string;
  revisionId: string;
}

function exactPin(source: StarterPin): StarterPin {
  return { key: source.key, version: source.version, digest: source.digest };
}

/**
 * Prepared experience wins. A custom premise must be nonempty after trimming and
 * no longer than the field limit; the selection keeps the original text.
 */
export function selectionForLaunch(input: {
  experience: StarterPin | undefined;
  premise: string;
  profilePin: StorytellerPin | undefined;
  references: readonly ChosenReference[];
  preset: Preset;
  template: StarterPin | undefined;
  inspect: boolean;
  executionMode: ExecutionMode;
}): LaunchSelection | null {
  const mode = { executionMode: input.executionMode };
  const optIn = input.inspect ? { inspect: true as const } : {};
  if (input.experience) {
    return {
      kind: 'prepared',
      experiencePin: exactPin(input.experience),
      ...mode,
      ...optIn,
    };
  }
  if (input.premise.trim().length === 0) {
    return null;
  }
  if (input.premise.length > PREMISE_LIMIT) {
    return null;
  }
  return {
    kind: 'custom',
    premise: input.premise,
    // Without a choice the server applies the default Storyteller profile.
    ...(input.profilePin ? { profilePin: input.profilePin } : {}),
    references: input.references.map(({ collectionId, edition }) => ({
      collectionId,
      edition,
    })),
    creativeSettings: settingsFor(input.preset),
    ...(input.template ? { templatePin: exactPin(input.template) } : {}),
    ...mode,
    ...optIn,
  };
}
