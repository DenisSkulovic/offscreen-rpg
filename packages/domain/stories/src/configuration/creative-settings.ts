// Creative settings (CONVERGENCE §5): explicit writer-facing overrides plus the story's invention
// permissions. The application supplies no taste defaults.
import type { WriterFacingSettingsV1 } from '@offscreen/storyteller/schemas';
import type { z } from 'zod';
import {
  creativeSettingsInputSchema,
  expandPreset,
  INVENTION_DOMAINS,
  inventionSchema,
  rank,
  type CreativeSettingsInput,
  type Invention,
  type InventionDomain,
} from '../schemas.js';

/** What a revision stores: the client's settings with a required ceiling. */
export const storedCreativeSettingsSchema = creativeSettingsInputSchema.extend({
  inventionCeiling: inventionSchema,
});
export type StoredCreativeSettings = z.infer<
  typeof storedCreativeSettingsSchema
>;

export type SettingsIssue =
  | { code: 'above-ceiling'; domain: InventionDomain }
  | { code: 'preset-conflict'; domain: InventionDomain }
  | { code: 'ceiling-required' };

export type SettingsValidation =
  { kind: 'ok' } | { kind: 'invalid-settings'; issues: SettingsIssue[] };

export function validateSettings(
  next: Pick<StoredCreativeSettings, 'invention' | 'inventionPreset'>,
  ceiling: Invention,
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
  return issues.length === 0
    ? { kind: 'ok' }
    : { kind: 'invalid-settings', issues };
}

type InvalidSettingsValidation = Exclude<SettingsValidation, { kind: 'ok' }>;

/** The settings revision 1 stores: the client states the ceiling. */
export function initialSettings(
  given: CreativeSettingsInput,
):
  { kind: 'ok'; settings: StoredCreativeSettings } | InvalidSettingsValidation {
  const { inventionCeiling: ceiling, ...settings } = given;
  if (!ceiling) {
    return {
      kind: 'invalid-settings',
      issues: [{ code: 'ceiling-required' }],
    };
  }
  const checked = validateSettings(settings, ceiling);
  if (checked.kind !== 'ok') {
    return checked;
  }
  return { kind: 'ok', settings: { ...settings, inventionCeiling: ceiling } };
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
