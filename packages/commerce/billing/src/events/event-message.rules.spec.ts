import { expect, test } from 'vitest';
import { readEventMessage } from './event-message.rules.js';

function read(body: string) {
  return readEventMessage(Buffer.from(body));
}

test('BIL-202 a message that is a JSON object with a Stripe event id gives that id', () => {
  expect(read('{"eventId":"evt_1Ab_2"}')).toStrictEqual({
    kind: 'event',
    eventId: 'evt_1Ab_2',
  });
  expect(read('{"eventId":"evt_1","more":true}')).toStrictEqual({
    kind: 'event',
    eventId: 'evt_1',
  });
});

test.each([
  '',
  'evt_1',
  'null',
  '[]',
  '"evt_1"',
  '{}',
  '{"eventId":1}',
  '{"eventId":"sub_1"}',
  '{"eventId":"evt_"}',
  '{"eventId":"evt_1 and more"}',
  `{"eventId":"evt_${'a'.repeat(300)}"}`,
])('BIL-202 the body %s gives no id', (body) => {
  expect(read(body)).toStrictEqual({ kind: 'malformed' });
});
