import { createCipheriv } from 'node:crypto';
import { defaultPayloadConverter } from '@temporalio/common';
import type { Payload } from '@temporalio/common';
import proto from '@temporalio/proto';
import { must } from './must.js';

export const canary = 'CANARY-7f3a91';
export const keyA = { id: 'key-a', key: Buffer.alloc(32, 0xa7) };
export const keyB = { id: 'key-b', key: Buffer.alloc(32, 0xb3) };
export const PayloadMessage = proto.temporal.api.common.v1.Payload;
export function serialize(payload: Payload): Uint8Array {
  return PayloadMessage.encode(payload).finish();
}
export function text(bytes: Uint8Array | null | undefined): string {
  return Buffer.from(bytes ?? []).toString('utf8');
}

export function small(): Payload {
  return must(defaultPayloadConverter.toPayload({ canary }), 'small payload');
}
/** A payload whose data is `bytes` long and starts with the canary. */
export function sized(bytes: number): Payload {
  const data = Buffer.alloc(bytes, 0x61);
  data.write(canary);
  return { metadata: { encoding: Buffer.from('binary/plain') }, data };
}

/** Encrypts `payload` exactly as the documented format says, independent of the package. */
export function sealByHand(payload: Payload, key: { id: string; key: Buffer }) {
  const iv = Buffer.alloc(12, 0x1f);
  const cipher = createCipheriv('aes-256-gcm', key.key, iv);
  cipher.setAAD(Buffer.from(key.id));
  const sealed = Buffer.concat([
    cipher.update(serialize(payload)),
    cipher.final(),
  ]);
  return {
    metadata: {
      encoding: Buffer.from('binary/encrypted'),
      'encryption-key-id': Buffer.from(key.id),
    },
    data: Buffer.concat([iv, sealed, cipher.getAuthTag()]),
  };
}
