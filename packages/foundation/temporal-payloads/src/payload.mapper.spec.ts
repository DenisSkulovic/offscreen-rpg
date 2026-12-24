import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  decodePayload,
  encodePayload,
  metadataString,
} from './payload.mapper.js';

// The protobuf of temporal.api.common.v1.Payload: field 1 a metadata map, field 2 the data.
const wire = Buffer.from([
  0x0a, 0x06, 0x0a, 0x01, 0x6b, 0x12, 0x01, 0x76, 0x12, 0x02, 0x68, 0x69,
]);
const payload = {
  metadata: { k: Buffer.from('v') },
  data: Buffer.from('hi'),
};

test('TP-18 a payload is sealed and stored as its protobuf bytes, and read back from them', () => {
  assert.deepEqual(Buffer.from(encodePayload(payload)), wire);
  const decoded = decodePayload(wire);
  assert.deepEqual(Buffer.from(decoded.data ?? []), payload.data);
  assert.equal(metadataString(decoded, 'k'), 'v');
});

test('TP-7 a label that is not there reads as none', () => {
  assert.equal(metadataString(payload, 'k'), 'v');
  assert.equal(metadataString(payload, 'encoding'), undefined);
  assert.equal(metadataString({ data: payload.data }, 'encoding'), undefined);
});
