import type { z } from 'zod';
import type { customSettings } from '../schemas/selection.js';

type Settings = z.infer<typeof customSettings>;

/** The open-world default of an original custom world (OD-W6-8a). */
export function openWorld(): Settings {
  const broad = (): Settings['invention'] => ({
    characters: 'broad',
    places: 'broad',
    groups: 'broad',
    worldElements: 'broad',
    history: 'broad',
  });
  return {
    overrides: {},
    invention: broad(),
    inventionPreset: 'open-world',
    inventionCeiling: broad(),
  };
}
