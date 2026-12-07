// Creative settings (CONVERGENCE §5): explicit writer-facing overrides plus the story's invention
// permissions. The application supplies no taste defaults.
import {
  writerFacingSettingsSchema,
  type WriterFacingSettingsV1,
} from '@offscreen/storyteller';
import { z } from 'zod';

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

const LOCK = new RegExp(`^invention\\.(${INVENTION_DOMAINS.join('|')})$`);
const locksSchema = z
  .array(z.string().regex(LOCK))
  .max(CREATIVE_SETTINGS_LIMITS.locks)
  .refine((locks) => new Set(locks).size === locks.length, {
    message: 'a lock may appear once',
  });

/** What a client may send. Locks come from prepared release metadata, never from a client. */
export const creativeSettingsInputSchema = z.strictObject({
  overrides: writerFacingSettingsSchema,
  invention: inventionSchema,
  inventionPreset: z.enum(INVENTION_PRESETS),
  inventionCeiling: inventionSchema.optional(),
});
export type CreativeSettingsInput = z.infer<typeof creativeSettingsInputSchema>;

export const storedCreativeSettingsSchema = z.strictObject({
  overrides: writerFacingSettingsSchema,
  invention: inventionSchema,
  inventionPreset: z.enum(INVENTION_PRESETS),
  inventionCeiling: inventionSchema,
  locks: locksSchema,
});
export type StoredCreativeSettings = z.infer<
  typeof storedCreativeSettingsSchema
>;

const rank = (level: InventionLevel) => INVENTION_LEVELS.indexOf(level);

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
        if (domain === 'groups' || domain === 'history')
          return 'reference-only';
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

export type SettingsIssue =
  | { code: 'above-ceiling'; domain: InventionDomain }
  | { code: 'preset-conflict'; domain: InventionDomain }
  | { code: 'locked-value'; domain: InventionDomain }
  | { code: 'unsupported-lock'; lock: string }
  | { code: 'ceiling-required' }
  | { code: 'ceiling-not-allowed' };

export type SettingsValidation =
  { kind: 'ok' } | { kind: 'invalid-settings'; issues: SettingsIssue[] };

/** A locked domain with no release value to compare against is refused, never assumed. */
export function validateSettings(
  next: Pick<StoredCreativeSettings, 'invention' | 'inventionPreset'>,
  ceiling: Invention,
  locks: readonly string[],
  lockedValues?: Partial<Invention>,
): SettingsValidation {
  const issues: SettingsIssue[] = [];
  const preset = expandPreset(next.inventionPreset, ceiling);
  for (const domain of INVENTION_DOMAINS) {
    if (rank(next.invention[domain]) > rank(ceiling[domain]))
      issues.push({ code: 'above-ceiling', domain });
    if (preset && next.invention[domain] !== preset[domain])
      issues.push({ code: 'preset-conflict', domain });
  }
  for (const lock of locks) {
    const domain = INVENTION_DOMAINS.find((d) => lock === `invention.${d}`);
    if (!domain) issues.push({ code: 'unsupported-lock', lock });
    else if (next.invention[domain] !== lockedValues?.[domain])
      issues.push({ code: 'locked-value', domain });
  }
  return issues.length === 0
    ? { kind: 'ok' }
    : { kind: 'invalid-settings', issues };
}

export type EffectiveSettings = {
  writerFacing: WriterFacingSettingsV1;
  permissions: Omit<StoredCreativeSettings, 'overrides'>;
};

/** An override replaces its whole top-level field; nothing is merged inside a field. */
export function resolveEffectiveSettings(
  profileDefaults: WriterFacingSettingsV1 | null,
  stored: StoredCreativeSettings,
): EffectiveSettings {
  const { overrides, ...permissions } = stored;
  const given = Object.fromEntries(
    Object.entries(overrides).filter(([, value]) => value !== undefined),
  );
  return {
    writerFacing: { ...profileDefaults, ...given },
    permissions,
  };
}
