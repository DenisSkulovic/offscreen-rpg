import type { ObjectStorage } from '@offscreen/object-storage';

/** The payload metadata key that labels a payload's encoding. */
export const encodingKey = 'encoding';

/** Encrypted payloads larger than this are stored in object storage. */
export const CLAIM_THRESHOLD_BYTES = 131_072;

export interface ClaimCheckOptions {
  storage: ObjectStorage;
  namespace: string;
}
