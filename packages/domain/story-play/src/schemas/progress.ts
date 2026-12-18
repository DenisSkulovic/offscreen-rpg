import { z } from 'zod';

/** The safe player phases of LWP §2. Nothing else about execution reaches a player. */
export const playerPhaseSchema = z.enum([
  'preparing',
  'writing',
  'researching',
  'awaiting_publication',
  'held',
  'failed',
  'completed',
]);
export type PlayerPhase = z.infer<typeof playerPhaseSchema>;

/**
 * The player stream. `phase` is also the hint to refetch the story; there is no event id and no
 * content. `owner` is the session incarnation tag.
 */
export const playerEventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('ready'),
    protocol: z.literal(1),
    tier: z.literal('player'),
    owner: z.string().min(1),
    storyId: z.uuid(),
  }),
  z.strictObject({ type: z.literal('phase'), phase: playerPhaseSchema }),
  z.strictObject({ type: z.literal('heartbeat') }),
]);
export type PlayerEvent = z.infer<typeof playerEventSchema>;
