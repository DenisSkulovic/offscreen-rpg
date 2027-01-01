import type { EventMessage } from './dispatch.types.js';

/**
 * The message of a stored event: its id alone (BIL-201), for the exchange and the routing key
 * that the broker's definitions declare (BIL-199).
 */
export function toEventMessage(eventId: string): EventMessage {
  return {
    exchange: 'billing.events',
    routingKey: 'stripe.event.received',
    content: Buffer.from(JSON.stringify({ eventId })),
    options: {
      mandatory: true,
      persistent: true,
      messageId: eventId,
      contentType: 'application/json',
    },
  };
}
