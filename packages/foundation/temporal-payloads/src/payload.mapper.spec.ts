import { expect, test } from 'vitest';

import {
  decodePayload,
  encodePayload,
  metadataString,
} from './payload.mapper.js';

// The protobuf of temporal.api.common.v1.Payload: field 1 a metadata map, field 2 the data.
const WIRE = Buffer.from([
  0x0a, 0x06, 0x0a, 0x01, 0x6b, 0x12, 0x01, 0x76, 0x12, 0x02, 0x68, 0x69,
]);
const PAYLOAD = {
  metadata: { k: Buffer.from('v') },
  data: Buffer.from('hi'),
};

test('TP-18 a payload is sealed and stored as its protobuf bytes, and read back from them', () => {
  const encoded = encodePayload(PAYLOAD);

  const decoded = decodePayload(WIRE);
  expect(Buffer.from(encoded)).toStrictEqual(WIRE);
  expect(Buffer.from(decoded.data ?? [])).toStrictEqual(PAYLOAD.data);
  expect(metadataString(decoded, 'k')).toBe('v');
});

test.each([
  { payload: PAYLOAD, key: 'k', value: 'v' },
  { payload: PAYLOAD, key: 'encoding', value: undefined },
  { payload: { data: PAYLOAD.data }, key: 'encoding', value: undefined },
])('TP-7 the label "$key" reads as $value', ({ payload, key, value }) => {
  expect(metadataString(payload, key)).toBe(value);
});
