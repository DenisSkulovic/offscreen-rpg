import { z } from 'zod';

export type EventMessage =
  | { readonly kind: 'event'; readonly eventId: string }
  | { readonly kind: 'malformed' };

// A later sender may add keys: an older reader still finds the id.
const messageSchema = z.object({
  eventId: z.string().regex(/^evt_[A-Za-z0-9_]{1,250}$/),
});

/** What a message asks for: a Stripe event by its id, or nothing that can be read (BIL-202). */
export function readEventMessage(body: Buffer): EventMessage {
  let value: unknown;
  try {
    value = JSON.parse(body.toString());
  } catch {
    return { kind: 'malformed' };
  }
  const { data } = messageSchema.safeParse(value);
  return data === undefined
    ? { kind: 'malformed' }
    : { kind: 'event', eventId: data.eventId };
}
