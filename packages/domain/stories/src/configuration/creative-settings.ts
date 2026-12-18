// Creative settings (CONVERGENCE §5): explicit writer-facing overrides plus the story's invention
// permissions. The application supplies no taste defaults.
import type { WriterFacingSettingsV1 } from '@offscreen/storyteller/schemas';
import { z } from 'zod';
import {
  CREATIVE_SETTINGS_LIMITS,
  creativeSettingsInputSchema,
  expandPreset,
  INVENTION_DOMAINS,
  inventionSchema,
  rank,
  type CreativeSettingsInput,
  type Invention,
  type InventionDomain,
  type InventionPreset,
} from '../schemas.js';

const LOCK = new RegExp(`^invention\\.(${INVENTION_DOMAINS.join('|')})$`);

const locksSchema = z
  .array(z.string().regex(LOCK))
  .max(CREATIVE_SETTINGS_LIMITS.locks)
  .refine((locks) => new Set(locks).size === locks.length, {
    error: 'a lock may appear once',
  });

/** What a revision stores: the client's settings with a required ceiling and the release locks. */
export const storedCreativeSettingsSchema = creativeSettingsInputSchema.extend({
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
    if (rank(next.invention[domain]) > rank(ceiling[domain])) {
      issues.push({ code: 'above-ceiling', domain });
    }
    if (preset && next.invention[domain] !== preset[domain]) {
      issues.push({ code: 'preset-conflict', domain });
    }
  }
  for (const lock of locks) {
    const domain = INVENTION_DOMAINS.find((d) => lock === `invention.${d}`);
    if (!domain) {
      issues.push({ code: 'unsupported-lock', lock });
    } else if (next.invention[domain] !== lockedValues?.[domain]) {
      issues.push({ code: 'locked-value', domain });
    }
  }
  return issues.length === 0
    ? { kind: 'ok' }
    : { kind: 'invalid-settings', issues };
}

type InvalidSettingsValidation = Exclude<SettingsValidation, { kind: 'ok' }>;

/** The prepared-release facts that fix a new story's ceiling and locks. */
interface PreparedRelease {
  inventionCeiling: Invention;
  releaseInvention: Invention;
  locks: string[];
}

/** The caller's settings, or with none the prepared release's own recommended invention and preset. */
export function settingsOrReleaseDefaults(
  given: CreativeSettingsInput | undefined,
  prepared: (PreparedRelease & { releasePreset: InventionPreset }) | undefined,
): CreativeSettingsInput | undefined {
  return (
    given ??
    (prepared && {
      overrides: {},
      invention: prepared.releaseInvention,
      inventionPreset: prepared.releasePreset,
    })
  );
}

/**
 * The settings revision 1 stores. A prepared release fixes the ceiling and the locks (compared
 * with its own recommended values); otherwise the client states the ceiling and nothing is locked.
 */
export function initialSettings(
  given: CreativeSettingsInput,
  prepared: PreparedRelease | undefined,
):
  { kind: 'ok'; settings: StoredCreativeSettings } | InvalidSettingsValidation {
  const { inventionCeiling: stated, ...settings } = given;
  if (prepared && stated) {
    return {
      kind: 'invalid-settings',
      issues: [{ code: 'ceiling-not-allowed' }],
    };
  }
  const ceiling = prepared ? prepared.inventionCeiling : stated;
  if (!ceiling) {
    return {
      kind: 'invalid-settings',
      issues: [{ code: 'ceiling-required' }],
    };
  }
  const locks = prepared?.locks ?? [];
  const checked = validateSettings(
    settings,
    ceiling,
    locks,
    prepared?.releaseInvention,
  );
  if (checked.kind !== 'ok') {
    return checked;
  }
  return {
    kind: 'ok',
    settings: { ...settings, inventionCeiling: ceiling, locks },
  };
}

export interface EffectiveSettings {
  writerFacing: WriterFacingSettingsV1;
  permissions: Omit<StoredCreativeSettings, 'overrides'>;
}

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
