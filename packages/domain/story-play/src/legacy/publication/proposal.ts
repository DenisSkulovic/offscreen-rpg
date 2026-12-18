import { z } from 'zod';
import type { WriterPurpose } from '../writing/policy.js';

const change = z.union([
  z.strictObject({ path: z.string().max(1100) }),
  z.strictObject({ removed: z.string().max(1100) }),
]);
const common = {
  changes: z.array(change).max(256),
  privateRetain: z.array(z.string().max(1100)).max(64),
  releaseDrafts: z.array(z.uuid()).max(64),
};
const intention = z.strictObject({
  label: z.string().min(1).max(120),
  intent: z.string().min(1).max(1000),
});
export const offeredIntentionsSchema = z.array(intention).min(1).max(4);

const initializationProposalSchema = z.strictObject(common);
const passageProposalSchema = z.strictObject({
  passage: z.union([
    z.strictObject({ kind: z.literal('direct'), text: z.string().min(1) }),
    z.strictObject({
      kind: z.literal('selected-file'),
      path: z.string().max(1100),
    }),
  ]),
  ...common,
  offeredIntentions: offeredIntentionsSchema,
});

/** The strict `submit_proposal` input of each purpose (CHANGE item 1). */
export function proposalSchemaFor(purpose: WriterPurpose) {
  return purpose === 'initialization'
    ? initializationProposalSchema
    : passageProposalSchema;
}
export type Proposal =
  | z.infer<typeof initializationProposalSchema>
  | z.infer<typeof passageProposalSchema>;
