import { fileURLToPath } from 'node:url';
import type { DataConverter, PayloadCodec } from '@temporalio/common';
import { ClaimCheckCodec, type ClaimCheckOptions } from './claim-check.js';
import { EncryptionCodec } from './codec.js';
import type { KeyRing } from './key-ring.js';

/** Resolved file path of the failure converter module; pass it as `failureConverterPath`. */
export const failureConverterPath = fileURLToPath(
  new URL('./failure-converter.js', import.meta.url),
);

/**
 * One converter for every Client and Worker. Codec order is encrypt first, claim check second,
 * so object storage only ever holds ciphertext.
 */
export function createDataConverter(options: {
  keyRing: KeyRing;
  claimCheck?: ClaimCheckOptions;
}): DataConverter {
  const payloadCodecs: PayloadCodec[] = [new EncryptionCodec(options.keyRing)];
  if (options.claimCheck) {
    payloadCodecs.push(new ClaimCheckCodec(options.claimCheck));
  }
  return { payloadCodecs, failureConverterPath };
}
