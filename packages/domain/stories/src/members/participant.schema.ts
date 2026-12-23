import { z } from 'zod';

const targetSchema = z.strictObject({
  storyId: z.uuid(),
  userId: z.string().min(1).max(256),
});

export const participantSchema = targetSchema.extend({
  capability: z.enum(['read', 'play']),
});
export type ParticipantQuery = z.infer<typeof participantSchema>;

export const memberTargetSchema = targetSchema;
export type MemberTarget = z.infer<typeof memberTargetSchema>;

export const capabilitiesSchema = targetSchema.extend({
  canAdmin: z.boolean(),
  canRead: z.boolean(),
  canPlay: z.boolean(),
});
