import { fileURLToPath } from 'node:url';
import type { DataConverter } from '@temporalio/common';
import { ClaimCheckCodec } from './claim-check.codec.js';
import { EncryptionCodec } from './encryption.codec.js';
import type { KeyRing } from './key-ring.rules.js';
import type { ClaimCheckOptions } from './payload.types.js';

/** Resolved file path of the failure converter module; pass it as `failureConverterPath`. */
export const failureConverterPath = fileURLToPath(
  new URL('./failure-converter.entry.js', import.meta.url),
);

/**
 * One converter for every Client and Worker. Codec order is encrypt first, claim check second,
 * so object storage only ever holds ciphertext.
 */
export function createDataConverter(options: {
  readonly keyRing: KeyRing;
  readonly claimCheck: ClaimCheckOptions;
}): DataConverter {
  return {
    payloadCodecs: [
      new EncryptionCodec(options.keyRing),
      new ClaimCheckCodec(
        options.claimCheck.storage,
        options.claimCheck.namespace,
      ),
    ],
    failureConverterPath,
  };
}
