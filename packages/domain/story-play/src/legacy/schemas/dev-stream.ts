import { z } from 'zod';

/**
 * `<attemptId>:<stepOrdinal>.<effectOrdinal>`: the SSE id and `Last-Event-ID`. Steps and effects
 * are numbered separately, so a position holds the last of each (0 for none).
 */
export const devCursorPattern =
  /^([0-9a-f-]{36}):(0|[1-9][0-9]{0,9})\.(0|[1-9][0-9]{0,9})$/;

/**
 * The development stream (LWP §2). Only `timeline` carries an `id`; a preview is provisional,
 * is never replayed and never advances the cursor.
 */
export const devEventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('ready'),
    protocol: z.literal(1),
    tier: z.literal('dev'),
    owner: z.string().min(1),
    storyId: z.uuid(),
  }),
  // Discard the shown timeline and preview and read the workbench again.
  z.strictObject({
    type: z.literal('snapshot'),
    attemptId: z.uuid().nullable(),
  }),
  z.strictObject({
    type: z.literal('timeline'),
    id: z.string().regex(devCursorPattern),
    kind: z.enum(['step', 'effect']),
    data: z.record(z.string(), z.unknown()),
  }),
  // Something changed, possibly in a row already sent: refetch.
  z.strictObject({ type: z.literal('changed') }),
  z.strictObject({
    type: z.literal('preview'),
    attemptId: z.uuid(),
    stepId: z.string().min(1),
    // A jump from the previous `lastSeq` of the same step is a gap.
    firstSeq: z.number().int().nonnegative(),
    lastSeq: z.number().int().nonnegative(),
    text: z.string(),
  }),
  z.strictObject({ type: z.literal('preview-interrupted') }),
  // No preview on this connection; the timeline is unaffected.
  z.strictObject({ type: z.literal('preview-unavailable') }),
  z.strictObject({ type: z.literal('heartbeat') }),
]);
export type DevEvent = z.infer<typeof devEventSchema>;
