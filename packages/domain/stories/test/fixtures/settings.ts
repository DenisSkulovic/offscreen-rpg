// Explicit creative settings for native suites: the custom-world default (OD-W6-8a).
import type { Invention, InventionLevel } from '../../src/schemas.js';

export const everywhere = (level: InventionLevel): Invention => ({
  characters: level,
  places: level,
  groups: level,
  worldElements: level,
  history: level,
});

export const savedSettings = {
  overrides: {},
  invention: everywhere('broad'),
  inventionPreset: 'open-world' as const,
};

export const creativeSettings = {
  ...savedSettings,
  inventionCeiling: everywhere('broad'),
};

/** Column values for raw inserts that bypass the operations. */
export const SETTINGS_COLUMNS = 'creative_settings, settings_schema_version';
export const SETTINGS_VALUES = `'${JSON.stringify({ ...creativeSettings, locks: [] })}', 1`;
