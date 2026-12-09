// Browser-safe Stories definitions and read shapes. Zod only: no server module.
import { writerFacingSettingsSchema } from '@offscreen/storyteller/schemas';
import { z } from 'zod';

export const STORY_LIMITS = {
  /** Operation bound in UTF-16 code units; the table bounds code points (stricter here, never looser). */
  directionUnits: 24000,
  titleCodePoints: 200,
  keyChars: 128,
  maxReferences: 4,
} as const;

export const INVENTION_DOMAINS = [
  'characters',
  'places',
  'groups',
  'worldElements',
  'history',
] as const;
/** Ordered from most to least restrictive. */
export const INVENTION_LEVELS = [
  'reference-only',
  'compatible-additions',
  'broad',
] as const;
export const INVENTION_PRESETS = [
  'canon-bound',
  'grounded-expansion',
  'open-world',
  'custom',
] as const;

export type InventionDomain = (typeof INVENTION_DOMAINS)[number];
export type InventionLevel = (typeof INVENTION_LEVELS)[number];
export type InventionPreset = (typeof INVENTION_PRESETS)[number];

/**
 * Input bounds in UTF-16 units, published for option listings. The writer-facing bounds are
 * enforced by Storyteller's schema; the unit test holds these numbers to it.
 */
export const CREATIVE_SETTINGS_LIMITS = {
  tone: { tags: 8, tagUnits: 40, guidanceUnits: 1000 },
  activityEmphasis: { tags: 6, tagUnits: 40, guidanceUnits: 500 },
  dramaticRhythm: { guidanceUnits: 500 },
  narrativeInitiative: { guidanceUnits: 500 },
  surpriseCharacter: { guidanceUnits: 500 },
  locks: 16,
} as const;

const levelSchema = z.enum(INVENTION_LEVELS);
export const inventionSchema = z.strictObject({
  characters: levelSchema,
  places: levelSchema,
  groups: levelSchema,
  worldElements: levelSchema,
  history: levelSchema,
});
export type Invention = z.infer<typeof inventionSchema>;

/** What a client may send. Locks come from prepared release metadata, never from a client. */
export const creativeSettingsInputSchema = z.strictObject({
  overrides: writerFacingSettingsSchema,
  invention: inventionSchema,
  inventionPreset: z.enum(INVENTION_PRESETS),
  inventionCeiling: inventionSchema.optional(),
});
export type CreativeSettingsInput = z.infer<typeof creativeSettingsInputSchema>;

export const rank = (level: InventionLevel) => INVENTION_LEVELS.indexOf(level);

const perDomain = (
  level: (domain: InventionDomain) => InventionLevel,
): Invention => ({
  characters: level('characters'),
  places: level('places'),
  groups: level('groups'),
  worldElements: level('worldElements'),
  history: level('history'),
});

/** The values a named preset stands for under a ceiling; `custom` stands for none. */
export function expandPreset(
  preset: InventionPreset,
  ceiling: Invention,
): Invention | undefined {
  switch (preset) {
    case 'canon-bound':
      return perDomain(() => 'reference-only');
    case 'grounded-expansion':
      return perDomain((domain) => {
        if (domain === 'groups' || domain === 'history') {
          return 'reference-only';
        }
        return rank(ceiling[domain]) < rank('compatible-additions')
          ? ceiling[domain]
          : 'compatible-additions';
      });
    case 'open-world':
      return perDomain((domain) => ceiling[domain]);
    case 'custom':
      return undefined;
  }
}

export const STORY_LIST_LIMITS = {
  defaultPage: 20,
  maxPage: 50,
  cursorChars: 512,
} as const;

/** The server fallback for a story without a title. */
export const UNTITLED_STORY_TITLE = 'Untitled story';

/** `?cursor=&limit=`; the cursor is opaque. */
export const listStoriesQuerySchema = z.strictObject({
  cursor: z.string().min(1).max(STORY_LIST_LIMITS.cursorChars).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(STORY_LIST_LIMITS.maxPage)
    .optional(),
});
export type ListStoriesQuery = z.infer<typeof listStoriesQuerySchema>;

/** The Stories-owned part of a story summary. */
export const memberStorySchema = z.strictObject({
  storyId: z.uuid(),
  title: z.string().min(1),
  canRead: z.boolean(),
  canPlay: z.boolean(),
});
export type MemberStory = z.infer<typeof memberStorySchema>;

export const memberStoryPageSchema = z.strictObject({
  items: z.array(memberStorySchema).max(STORY_LIST_LIMITS.maxPage),
  nextCursor: z.string().max(STORY_LIST_LIMITS.cursorChars).optional(),
});
export type MemberStoryPage = z.infer<typeof memberStoryPageSchema>;
