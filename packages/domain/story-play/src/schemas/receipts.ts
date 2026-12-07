import { z } from 'zod';

/** `202` of `PUT /stories/launches/:launchId`. */
export const launchReceiptSchema = z.strictObject({
  launchId: z.uuid(),
  storyId: z.uuid(),
  statusUrl: z.string().startsWith('/api/'),
});
export type LaunchReceipt = z.infer<typeof launchReceiptSchema>;

/** `202` of a decision, opening start or retry. */
export const commandReceiptSchema = z.strictObject({
  operationId: z.uuid(),
  admissionId: z.uuid(),
  attemptId: z.uuid(),
});
export type CommandReceipt = z.infer<typeof commandReceiptSchema>;
