import type { CatalogueProfiles } from '@offscreen/story-play/schemas';

export type StorytellerProfile = CatalogueProfiles['items'][number];

/** A Storyteller taken for the start: the revision that filled the text, and the text. */
export interface StorytellerChoice {
  profile: StorytellerProfile;
  prompt: string;
}

export const isEdited = ({ profile, prompt }: StorytellerChoice) =>
  prompt !== profile.instructions;
