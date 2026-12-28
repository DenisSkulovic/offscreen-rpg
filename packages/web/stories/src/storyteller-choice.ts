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
  value: StorytellerChoice | undefined,
): string {
  if (value) {
    const edited = isEdited(value) ? ', prompt edited' : '';
    return `Storyteller: ${value.profile.name}${edited}`;
  }
  if (profiles?.default === null) {
    return 'The default storyteller is unavailable; choose one to continue.';
  }
  const fallback = profiles?.items.find(
    ({ profileId }) => profileId === profiles.default?.profileId,
  );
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
    // A text restored to the own one is no edit, so it follows the listed profile.
    return isEdited(draft) ? draft : { profile, prompt: profile.instructions };
  }
  return value?.profile.profileId === profile.profileId && isEdited(value)
    ? value
    : { profile, prompt: profile.instructions };
}

/**
 * Whether the Storyteller that will write has a kept text that the start would not send
 * (STW-95).
 */
export function hasUnusedEdit(
  drafts: Drafts,
  value: StorytellerChoice | undefined,
  defaultId: string | undefined,
): boolean {
  const draft = drafts[value?.profile.profileId ?? defaultId ?? ''];
  if (!draft) {
    return false;
  }
  // Without a chosen edit the start sends none, so the Storyteller's own text writes.
  return value && isEdited(value)
    ? !isEdited(draft) || draft.prompt !== value.prompt
    : isEdited(draft);
}

/**
 * The listed Storytellers, and any with an edited text that a later read no longer lists, so that
 * Select never takes another by accident (STW-65).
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
 * taking it would replace (STW-59).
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
