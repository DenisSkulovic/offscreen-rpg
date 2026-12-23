import type { Payload } from '@temporalio/common';
import proto from '@temporalio/proto';

const PayloadMessage = proto.temporal.api.common.v1.Payload;

export function encodePayload(payload: Payload): Uint8Array {
  return PayloadMessage.encode(payload).finish();
}

export function decodePayload(bytes: Uint8Array): Payload {
  return PayloadMessage.decode(bytes);
}

export function metadataString(
  payload: Payload,
  key: string,
): string | undefined {
  const value = payload.metadata?.[key];
  return value ? Buffer.from(value).toString('utf8') : undefined;
}
