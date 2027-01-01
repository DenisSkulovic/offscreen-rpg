import { expect, test } from 'vitest';
import { toEventMessage } from './dispatch-message.mapper.js';

test('BIL-199 BIL-201 the message holds the id alone, persistent and mandatory, for the exchange of the events', () => {
  const message = toEventMessage('evt_1');

  expect({
    ...message,
    content: message.content.toString(),
  }).toStrictEqual({
    exchange: 'billing.events',
    routingKey: 'stripe.event.received',
    content: '{"eventId":"evt_1"}',
    options: {
      mandatory: true,
      persistent: true,
      messageId: 'evt_1',
      contentType: 'application/json',
    },
  });
});
