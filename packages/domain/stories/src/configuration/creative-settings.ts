// Creative settings (CONVERGENCE §5): explicit writer-facing overrides plus the story's invention
// permissions. The application supplies no taste defaults.
import {
  writerFacingSettingsSchema,
  type WriterFacingSettingsV1,
} from '@offscreen/storyteller/schemas';
import { z } from 'zod';
import {
  CREATIVE_SETTINGS_LIMITS,
  expandPreset,
  INVENTION_DOMAINS,
  INVENTION_LEVELS,
  INVENTION_PRESETS,
  inventionSchema,
  rank,
  type Invention,
  type InventionDomain,
  type InventionLevel,
  type InventionPreset,
} from '../schemas.js';

export {
  CREATIVE_SETTINGS_LIMITS,
  creativeSettingsInputSchema,
  expandPreset,
  INVENTION_DOMAINS,
  INVENTION_LEVELS,
  INVENTION_PRESETS,
  inventionSchema,
} from '../schemas.js';
export type {
  CreativeSettingsInput,
  Invention,
  InventionDomain,
  InventionLevel,
  InventionPreset,
} from '../schemas.js';

const LOCK = new RegExp(`^invention\\.(${INVENTION_DOMAINS.join('|')})$`);

const locksSchema = z
  .array(z.string().regex(LOCK))
  .max(CREATIVE_SETTINGS_LIMITS.locks)
  .refine((locks) => new Set(locks).size === locks.length, {
    message: 'a lock may appear once',
  });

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
