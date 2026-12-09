import type { StarterPin, StarterRelease } from '@offscreen/content-packages';
import type { Tx } from '@offscreen/db';
import { verifyPreparedRelease } from './verify-prepared.js';
import { commitPublication, type PublicationResult } from './commit.js';
import {
  prepareAuthored,
  PublicationRefusal,
  type PreparedRelease,
} from './prepare.js';

/**
 * The authored predicate: a verified release published into a base-0 `prepared-opening`
 * admission with no attempt. No Usage operation and no fabricated Run, seal or settlement.
 * The release is validated (1..4 strict intentions) before the transaction body does
 * anything. Internal (not exported from the package); no clearance parameter.
 */
export async function commitPreparedOpening(
  tx: Tx,
  input: {
    readonly storyId: string;
    readonly userId: string;
    readonly admissionId: string;
    /** The story's managed collection, checked against the story root in the body. */
    readonly collectionId: string;
    readonly release: PreparedRelease;
  },
): Promise<PublicationResult> {
  let prepared;
  try {
    prepared = prepareAuthored(input);
  } catch (error) {
    if (error instanceof PublicationRefusal) {
      throw error;
    }
    throw new PublicationRefusal('invalid-release');
  }
  return commitPublication(tx, {
    prepared,
    provenance: 'authored',
    executorRef: null,
  });
}

/**
 * The production authored entry. The caller names a pin and passes the server's own
 * `readStarterRelease` result; that value is trusted server configuration, never request data.
 * No bytes, publication value or clearance are accepted. A pin that is no longer listed throws,
 * so a caller-owned launch transaction cannot commit its provisional story and admission.
 */
export async function publishPreparedOpening(
  tx: Tx,
  input: {
    readonly storyId: string;
    readonly userId: string;
    readonly admissionId: string;
    readonly collectionId: string;
    readonly pin: StarterPin;
    readonly release: StarterRelease;
  },
): Promise<PublicationResult> {
  const verified = verifyPreparedRelease(input.release, input.pin);
  if (verified.status === 'selection-stale') {
    throw new PublicationRefusal('selection-stale');
  }
  return commitPreparedOpening(tx, {
    storyId: input.storyId,
    userId: input.userId,
    admissionId: input.admissionId,
    collectionId: input.collectionId,
    release: verified.release,
  });
}
