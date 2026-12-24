import type { CatalogueProfiles } from '@offscreen/story-play/schemas';
import {
  PROFILE_LIMITS,
  profileBodySchema,
} from '@offscreen/storyteller/schemas';

export type StorytellerProfile = CatalogueProfiles['items'][number];

/** A Storyteller taken for the start: the revision that filled the text, and the text. */
export interface StorytellerChoice {
  profile: StorytellerProfile;
  prompt: string;
}

export const isEdited = ({ profile, prompt }: StorytellerChoice) =>
  prompt !== profile.instructions;

/** Who will write; without a choice, the server's default (STW-43). */
export function describeWriter(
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

/** What is wrong with a text beyond Storyteller's bound, if anything (STW-46). */
export function describeProblem(
  text: string,
  size: number,
): string | undefined {
  if (profileBodySchema.safeParse(text).success) {
    return undefined;
  }
  if (text.trim() === '') {
    return 'The prompt is blank.';
  }
  return size > PROFILE_LIMITS.bodyBytes
    ? 'The prompt is too long.'
    : 'The prompt cannot be used.';
}

export type Drafts = Readonly<Record<string, StorytellerChoice>>;

/** An edited text stays with the revision that filled it (STW-47). */
export function readDraft(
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
export function listShownProfiles(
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

/**
 * Whether Select takes the viewed draft, and the name of another Storyteller whose edited text
 * taking it would replace (STW-46).
 */
export function judgeDraft(
  profile: StorytellerProfile,
  draft: StorytellerChoice,
  value: StorytellerChoice | undefined,
): { selectable: boolean; replaces: string | undefined } {
  const chosen =
    value?.profile.headRevisionId === draft.profile.headRevisionId &&
    value.prompt === draft.prompt;
  const replaces =
    value && isEdited(value) && value.profile.profileId !== profile.profileId
      ? value.profile.name
      : undefined;
  return {
    selectable: !chosen && profileBodySchema.safeParse(draft.prompt).success,
    replaces,
  };
}
