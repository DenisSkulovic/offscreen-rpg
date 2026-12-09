// Browser-safe Storyteller definitions. Zod only: no server module.
import { z } from 'zod';

export {
  canonicalCreativeDefaults,
  writerFacingSettingsSchema,
  type WriterFacingSettingsV1,
} from './settings/writer-facing.js';

/** The exact profile revision a Story configuration or a mission captures. */
export const profilePinSchema = z.strictObject({
  profileId: z.uuid(),
  revisionId: z.uuid(),
});
export type ProfilePin = z.infer<typeof profilePinSchema>;
